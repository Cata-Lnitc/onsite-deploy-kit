[Home](../../README.md) · [简体中文](../zh-CN/recovery.md) · [Architecture](architecture.md) · [Roadmap](roadmap.md)

# Database migration, scheduled backups and rollback

## 3.0.0 suites

Use the [suite recovery procedure](suite.md) for streamed SQL, authenticated blocks, multiple SQLite files and managed assets. Plan a write pause. Enroll the recovery recipient and check independent fingerprints before the source identity is lost. The classic commands, size limits and file formats below apply only to their original profiles.

## 2.0.0 runbook

Run these commands in a [verified installation](deployment.md). Prefix Windows commands with `.\runtime\node.exe --no-addons src/cli.ts`. Rehearse with synthetic data first. Agree on acceptable data loss and recovery time before a real change.

| Purpose | Java and MySQL | Node and SQLite |
| --- | --- | --- |
| Review local copies | `status`, `points`, `diagnostics` | `node-app status`, `node-app points`, `node-app diagnostics` |
| Create a backup | `backup` pauses an active instance after confirmation | `node-app stop` then `node-app backup` |
| Verify a point | `restore-check --point ID` reimports into a disposable schema | `node-app restore-check --point ID` checks the digest, SQLite integrity and app contract |
| Restore data | `restore --point ID --confirm ID` creates a new database and asset directory | `node-app restore --point ID --confirm ID` creates another database file. Then run `node-app start` |
| Revert an application | `rollback` keeps additive changes and newer data | Use the matching original application. No automatic version migration |

An ID is 32 lowercase hexadecimal characters. Both values must match. `--yes` cannot authorize a data switch. Interactive restore defaults to the latest local point. Restoration creates a pre-change checkpoint, so the latest backup after a switch can represent the previous state. Record your selected ID. Do not remove live database files. If recovery fails, stop writes, preserve evidence and retain the last verified package.

### Java updates and interruption

1. Keep the exact base build, site file and signed releases. Place `manifest.json`, `manifest.sig` and `app/` under `updates/next/`. Follow the [change contract](../../examples/field-desk/change.json). Require compatibility with the previous application. A revision may add one nullable `INT`, `VARCHAR(64)` or `DATETIME` column. Use `change: null` for an application-only release.
2. Use `plan --for upgrade` to review version, resources, schema and approval digest. Run `upgrade` in a maintenance window. Restore a checkpoint in isolation, rehearse the change and reconcile the migration journal with MySQL metadata. The active pointer changes after process ownership and HTTP checks succeed.
3. On `REVERTED` inspect `status` and verify actual business results. After an interruption, inspect `.onsite/upgrade.json`, `operations.jsonl` and the local logs. Preview `plan --for resume`. Run `resume` only after confirming the original update and state. Preserve inconsistent state for manual review.
4. `rollback` selects the previous compatible application. For data corruption, identify a recovery point and reconcile later writes separately. Check application version, counts, critical fields, assets and a subsequent write.

### Schedule and limits

- The manager checks on startup and roughly once per minute while running. The default interval is 24 hours. A stopped instance catches up at the next launch. Review `status` and `diagnostics` for overdue copies or failures. Verify capacity and the most recent intact checkpoint.
- Java manages its own MySQL instance. The small-site profile accepts up to 256 standalone InnoDB tables, excluding views, external foreign keys, routines, events and triggers. SQL is limited to 32 MiB and controlled files to 512 items totaling 16 MiB. [mysqldump](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html) and a trial schema check column metadata, row counts, table checksums and sequences. Changes detected during capture invalidate that copy. AES-256-GCM protects `.onsite/points/` with Windows current-user DPAPI key wrapping. A consecutive scheduled checkpoint can retire the preceding scheduled one only after verification. Manage manual and pre-change copies separately.
- SQLite uses the [Node backup API](https://nodejs.org/api/sqlite.html) with file digest, integrity and foreign-key checks. Files and matching receipts under `.onsite-node/backups/` rely on filesystem permissions. Use encrypted storage and monitor growth. Neither profile automatically transfers copies offsite.

### Offline transfer to a Windows receiver

Java requires the exact original base build, site settings and matching signed application. Deploy on the receiver and stop both instances. Maintain separate directories and accounts. Allow a single writer during handover.

1. On the receiver use `receiver-init --yes`. Pin the printed SHA-256 independently. Copy only `.onsite/transfer/receiver.pub` to `recovery/receiver.pub` on the source. The receiver retains its private key.
2. On the stopped source use `export-point --point ID --expect RECEIVER_SHA256`. Copy `.onsite/transfer/outbox/ID.odkx` to `recovery/ID.odkx` on the receiver. Authenticate its digest through a separate trusted channel. Recipient encryption alone cannot prove who sent the file.
3. On the receiver run `import-point --point ID --expect TRANSFER_SHA256`. This only stages `.onsite/transfer/inbox/ID.odk`. Run `restore-check --point ID`, then deliberately switch using `restore --point ID --confirm ID`. Existing files are protected.
4. Prepare the recipient before losing access to the original computer. For the same Windows account and host, an original `ID.odk` can also be staged under `recovery/` for an explicit check on a clean, matching installation.

---

## Production design considerations

The following design extends beyond the commands and limits above. Qualify each additional capability separately.

**Recovery contract**　Switching application versions, changing the schema and restoring customer data are separate operations. Preserve committed business data by default. The example uses a fictional order service. All times and thresholds are illustrative.

## 1. Agree on two recovery objectives

| Objective | Customer question | Design impact |
| --- | --- | --- |
| RPO, recovery point objective | How much recent data can we afford to lose? | Backup interval, transaction log retention, attachment versioning and replication |
| RTO, recovery time objective | How long can the service remain unavailable? | Recovery media, spare hosts, data size and drill frequency |

A usable backup taken at 02:00 and a host failure at 16:00 leave about 14 hours of changes at risk without subsequent logs. A 15-minute loss tolerance requires proof that database logs, files and keys can recover to a common point within that tolerance. A database schedule alone cannot establish that result.

**First scope**　Single-host projects that allow brief write pauses, scheduled backups and recovery times measured by drills. Identify gaps during planning for sites that require uninterrupted writes, automatic failover or minute-level recovery.

## 2. Three paths into migration

| Scenario | Procedure | Stop when |
| --- | --- | --- |
| Empty database | Verify instance, database, emptiness, encoding and ownership. Initialize in version order with a restricted migration identity | Unknown tables, ambiguous environment or unapproved permissions |
| Existing release | Check migration digests, permitted starting versions and expected locking. Rehearse against a restored copy before the maintenance window | Changed history, gaps, failed rehearsal or insufficient time |
| Relocation | Import a copy into a new database, verify records, attachments, sequences and permissions. Freeze writes, reconcile deltas and switch the sole writer | Without reliable delta tracking use a final complete copy while writes are paused. Reschedule if it exceeds the window |

Changing database engines also requires project-specific type mapping, collations, time zones and SQL semantics. The toolkit can orchestrate reconciliation and cutover.

### One migration owner per project

- With a dedicated Flyway job, disable startup migration and withhold schema privileges from the ordinary runtime account.
- If Spring Boot owns migrations, admit a single controlled migrator and verify the observed schema before opening traffic. Review the application configuration against [Spring Boot database initialization](https://docs.spring.io/spring-boot/how-to/data-initialization.html).
- Node.js projects keep their current Prisma, Knex or other migration tool. Supply approved dependencies offline. Report executed versions, pending work and failure boundaries.
- Acquire toolkit and migrator locks in a documented order. Coordinate across hosts with database-side locking. If a process fails after a possible commit, examine both real structure and history before resuming.

## 3. Design for old versions

Consider an upgrade from application 1.3.0 to 1.4.0 and schema 12 to 13 that adds an external order number.

| Step | Contract |
| --- | --- |
| Expand | Add a nullable column and retain old fields, constraints and response formats |
| Coexist | Preserve old write semantics and tolerate missing values on historical rows. Checkpoint a batched backfill |
| Verify | On a copy, read and update a new record through the previous version. Ensure it preserves new values. Check attachment formats, sessions and job payloads |
| Contract | Retire old fields in a later approved release only after the compatibility window and a fresh recovery drill |

Even an additive change can fail an old application's startup checks. Several MySQL DDL statements cause implicit commits. An enclosing transaction cannot undo the entire migration. [MySQL implicit commits](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html)

## 4. Scheduled protection

**Scheduling.** Use Task Scheduler on Windows, a systemd timer on Linux and launchd on macOS. Recheck the last successful backup on boot and wake-up. Catch up according to the site policy. Serialize backup, migration and recovery per instance. An upgrade reuses its lock for its internal backup step. [Task Scheduler](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable) · [systemd.timer](https://www.freedesktop.org/software/systemd/man/256/systemd.timer.html) · [Apple scheduling](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html)

**Triggers.** Examples include 02:00 site time, before an upgrade or relocation, and manual requests. Select the actual interval from the RPO. Deduplicate overlapping triggers by instance and window, retain time zone and UTC timestamps, bound retries and report stale or failed backups through local status or approved internal notifications.

**Each recovery point should identify**

- Application and toolkit versions, exact artifact digests, runtime inventory, configuration revision and service registration instructions.
- Consistent database copy, migration history, encoding, permission reconstruction and any required log positions.
- Corresponding versions of attachments, uploads and durable queue state.
- Encryption and integrity metadata, an independent key custody reference, recovery instructions and drill evidence.
- External system owners, backup scope, coverage gaps and business effects that cannot be automatically undone.

### Database adapters

| Source | Initial approach | Constraints |
| --- | --- | --- |
| MySQL | Consistent InnoDB logical exports for moderate datasets. Inventory routines, triggers, events and permissions | Check nontransactional tables and exclude conflicting DDL. Shorter RPOs require continuous binary log retention and point-in-time drills. [mysqldump](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html) · [Backup policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html) |
| PostgreSQL, later | Custom format pg_dump with pg_restore | Record roles, tablespaces, extensions and required versions separately. Consider physical backups and WAL archiving when required. [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html) |
| SQLite, later | Online backup API or a consistent copy after a verified clean shutdown | Keep the running database on local storage, particularly in WAL mode. Copy completed backups to independent media. [Backup API](https://www.sqlite.org/backup.html) · [WAL](https://www.sqlite.org/wal.html) |

**Database and file consistency.** Pre-copy large assets. Quiesce writes, scheduled work and queue consumers. Drain requests, capture the final file inventory, reconcile changes and take the database copy. Validate file references. A routine backup can release writers once the consistent local copy is durable. An upgrade keeps writes closed until cutover conditions hold.

**Storage.** Produce a temporary set and verify integrity. Use a mature encrypted backup tool for independent customer-controlled storage. Escrow recovery keys separately. If the destination is unavailable, report pending replication, notify the operator and retry within a limit. Two partitions on a single disk share a failure domain. [Microsoft backup and restore guidance](https://learn.microsoft.com/en-us/azure/security/fundamentals/backup-plan-to-protect-against-ransomware)

**Retention.** Keep one designated, verified release rollback package per instance. Protect it until its successor passes recovery verification. Retain business data history under the site's own policy, including dependent base copies and logs. Cleanup requires an authorized scope and reference checks.

## 5. Choose recovery by data state

| Failure | Default behavior | Evidence required to proceed |
| --- | --- | --- |
| Invalid signature, inadequate capacity or wrong target | Stop before changes | New delivery or corrected plan |
| Pre-upgrade backup failure | Cancel migration, verify original service and reopen | Original release and data still agree |
| Interrupted migration with unknown outcome | Freeze writes, preserve evidence and inspect schema and migration history | Known commit boundary, approved continuation, forward patch or restore |
| Candidate fails before public writes and old version is compatible | Switch back to the authorized prior application and matching configuration. Keep the expanded schema | Readiness, read/write compatibility and sole worker ownership |
| New orders or uploads already accepted | Preserve current state and pause new writes. Switch application only if compatible. Otherwise prefer a forward fix | Reconciled records, documented gaps and business authorization |
| Incompatible versions and required data restore | Restore separately, replay verified changes and seek approval to switch data sources | Target, loss exposure, approval and operator recorded |
| Print, message or payment already requested | Check external status by operation ID and suppress blind replay | Confirmed external receipt or operator decision |

### Recovery exercise

Assume a backup at 14:00, writes admitted at 14:08 and 17 new orders by 14:12. Export now fails.

1. Preserve the current database and attachments. Identify all 17 business IDs, amounts and files.
2. If the previous release has verified read/write compatibility with schema 13, switch the application under the agreed approval while retaining current data. Recheck all 17 orders and their exports.
3. If incompatible, stop affected writes and prioritize a forward fix. When a restore is necessary, restore the 14:00 copy in isolation and reconcile later changes. The customer must decide any remaining gap.

**Pass criteria**　All 17 orders and attachments are present, totals match and there are no duplicate background effects. Process startup alone is insufficient.

## 6. Restore drills and handover

Use a separate directory, database, port and restricted network. Disable real printing, messaging, payment, synchronization and production queue consumption. Confirm key retrieval, decryption, schema, record counts, financial totals, attachment reads, sign-in and a representative workflow. Record the recovered point, actual duration, differences and owner.

Track **created → integrity checked → independently stored → isolated restore passed**. Only the final state qualifies as verified recovery evidence. Keep concise evidence for first delivery, major migrations and periodic exercises. Flag missing space or permission as an unverified recovery path.
