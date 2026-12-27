[Home](../../README.md) · [简体中文](../zh-CN/architecture.md) · [Recovery](recovery.md) · [Roadmap](roadmap.md)

# Architecture and delivery contract

## 3.0.0 suite architecture

Use the [suite operator guide](suite.md) for Windows projects. The signed stack binds the policy and application public key. Station settings are local. A Windows job owns private MySQL, a controlled migration runner, Java or Python applications and the loopback print queue. The console invokes the same CLI. Candidate checks precede pointer publication. Keep original media, application data, physical job receipts and receiver credentials separately.

The remaining sections preserve the classic modes and earlier design notes.

## Implemented in 2.0.0

[Operator guide](deployment.md) · [Recovery commands](recovery.md)

```text
src/cli.ts ─┬─ inspect → host/windows.ts or host/unix.ts → local reports
            ├─ Java → deploy/actions → InstanceHost → worker → maintenance
            │                                       ├─ private MySQL + scoped accounts
            │                                       └─ signed JAR release + controlled files
            ├─ node-app → portable/commands → server → app.mjs + SQLite
            └─ verify and diagnostics → core/media and filtered status
```

The two adapters share offline packaging, file validation, local inventory, schedules, diagnostic output and service-plan rendering. The Java supervisor owns a Windows job and a private MySQL data directory. The Node supervisor holds a separate SQLite lease. Only the Java adapter accepts signed application upgrades. The CLI renders service instructions for an operator. It never registers a background service itself.

`tools/release-files.mjs` lists public inputs explicitly. Site overrides, both instance directories and the signing identity remain outside Git. The initial signed Windows inventory covers the kit and sample. Replaceable application media is checked with a second signed manifest at upgrade time. [Service templates](../../src/host/service.ts) and [site examples](../../node.site.example.json) are intended for review.

## Design beyond this release

The following sections describe the longer-term architecture. External databases, persistent LAN access, generic service administration and enterprise storage require additional implementation or verification.

## 1. Start with one application host

The first deployment targets one supported host, one application instance and one identified database. The customer may provide a separate database server. The delivery medium contains the application, runtimes, migration assets and recovery tools. The toolkit runs on demand for installation, inspection, updates and backups. The operating system owns long-running services so the developer can disconnect.

The design addresses offline sites, repeated deployment work and recovery after an interrupted upgrade. Fleet scheduling, a permanent remote control plane, cluster management and cloud procurement are separate projects.

| Component | Proposed choice | Reason and trade-off |
| --- | --- | --- |
| Engine | Strict TypeScript compiled to JavaScript, shipped with a pinned, supported Node.js LTS patch | Reuses full-stack skills. A private tool runtime adds package size but removes the need to install Node or npm at the site. Application runtimes have separate lifecycles |
| CLI and contracts | Commander candidate, restricted YAML 1.2, JSON Schema and Ajv | Enforce the same rules at build and deployment time. Reject duplicate keys, custom types, unknown fields, external references and executable expressions |
| Build | Keep Maven, Gradle, npm or pnpm in the project build. Consider esbuild for the CLI | No dependency downloads or compilation at the site. Package native Node dependencies per platform, CPU, runtime and system libraries |
| Java | Executable JAR plus a redistributable private runtime | Start with a complete tested runtime. Evaluate jlink after testing fonts, time zones, reflection, cryptography and JDBC |
| Node.js and web | Production dependencies and built server files, static site or frontend embedded in a JAR | Keep a working asset server when the project already has one |
| Data | MySQL 8.4 and the existing Flyway history first, PostgreSQL and SQLite later | Connect to a prepared instance. Installing an engine, adopting a live database and upgrading database major versions need separate plans |
| State | Restricted local directories, immutable releases and an append-only JSONL journal per operation | No database dependency in the toolkit. Persist intent, observe the effect and record evidence before advancing |
| Integrity | Signed manifest, SHA-256 file digests and independent trust bootstrap | Use a standard verification API. Keep the private signing key in the release environment and ship the signature and key ID |
| Entry points | Local CLI with a potential signed Windows launcher and platform launchers for Linux and macOS | Elevate only the steps that require it. Give runtime and backup accounts separate permissions |
| Optional components | Existing HTTPS proxy, container adapter, Python/OCR and print workers | Add only declared and approved dependencies. A container profile requires a supported pre-existing engine |

Third-party components are candidates pending source, version, license, dependency, lifecycle script, network and permission review. See [Node.js releases](https://nodejs.org/en/about/previous-releases), [child processes](https://nodejs.org/api/child_process.html) and [signature verification](https://nodejs.org/api/crypto.html).

## 2. One engine, three inputs

```mermaid
flowchart TB
    subgraph Build["Controlled build environment"]
      A["Project build outputs"] --> B["Package per OS and CPU"]
      C["Reviewed tools and runtimes"] --> B
      B --> D["Signed manifest and offline media"]
    end
    subgraph Site["Customer network"]
      D --> E["Verify against independent trust"]
      F["Private site profile"] --> G["Inspect and plan changes"]
      E --> G
      G --> H["Authorize, lock and apply"]
      H --> J["Services and scheduled jobs"]
      H --> K["Migration and health checks"]
      H --> L["Journal and recovery index"]
      M["Customer credential store"] --> J
      M --> K
      L --> N["Independent backup location"]
    end
```

The **toolkit version** defines available actions. The **application release** defines the workload. The **site profile** identifies the resources and runtime identities. Record their independent versions, the release digest, site revision, target identity and actual database schema in each deployment receipt.

### Example: one service at two sites

Values are fictional. The application definition determines which fields a site can override.

```yaml
# Signed application definition
schemaVersion: 1
appId: sample-orders
release: "1.4.0"
workload:
  type: java-jar
  artifact: app/orders.jar
  runtime: java-25
  readiness: /health/ready
data:
  engine: mysql
  migrationOwner: flyway-job
  fromVersions: ["12"]
  targetVersion: "13"
  attachmentRoot: uploads
recovery:
  previousApp: "1.3.0"
  previousAppOnTargetSchema: requires-evidence
```

```yaml
# Synthetic site A. Keep actual profiles outside the repository.
siteId: demo-a
environment: trial
instance: orders-a
target: windows-x64
dataRoot: 'D:\ExampleData\Orders'
listen: '127.0.0.1:8180'
ingress: existing-reverse-proxy
databaseRef: site-db/orders-trial
appCredentialRef: vault/orders-runtime
migrationCredentialRef: vault/orders-migration
backupRef: site-backup/orders-trial
schedule:
  timeZone: Asia/Shanghai
  localTime: "02:00"
```

| Difference | Site A | Site B |
| --- | --- | --- |
| System | Windows x64 | Linux x64 |
| Shared | Order service JAR, migration 12 to 13, acceptance checks | Same |
| Platform package | Windows runtime and service wrapper | Linux runtime and systemd unit |
| Private assets | Site A database, paths, credentials and backup target | Independent site B resources and credential references |
| Next project | Replace the workload definition, artifacts and migrator with a Node.js project | Reuse preflight, journaling and recovery on both platforms |

The example binds to loopback behind an approved proxy. Without a proxy, specify the listener, certificate and audience for review. Public exposure requires explicit approval. A disconnected site must be able to resolve credential references and recover its keys without internet access.

### Proposed layouts

```text
delivery/                         Per-platform offline medium
  manifest.json                   Versions, platform, dependencies, hashes and compatibility
  manifest.sig                    Signature over the exact manifest bytes
  toolkit/                        Launcher, private Node, engine and recovery entry point
  runtime/                        Approved application runtimes and database clients
  app/                            Application and static assets
  migrations/                     Project migration assets and expected versions
  notices/                        Third-party licenses and software bill of materials

instance/                         Private customer storage
  releases/<release-id>/          Read-only application and default configuration
  shared/                         Durable configuration references, uploads and attachments
  state/                          Current version, recovery reference, locks and journal
  staging/                        Verified candidate on the destination volume
  logs/                           Redacted runtime and deployment logs
```

Keep database engine files in the engine's own data directory. Backups reside in independent storage, with a local index of their status. Namespace service names, tasks, paths and locks by project and instance. Reserve ports explicitly.

## 3. One approved action

| Proposed interface | Contract |
| --- | --- |
| `inspect` | Read-only findings with pass, warning, blocking and unknown states |
| `plan` | Show before and after, affected resources, downtime, backup destination, fallback and missing approvals |
| `apply` | Apply a reviewed install or upgrade plan that still matches the site |
| `status` | Report service state, release, schema, backup freshness and last recovery drill |
| `backup` / `restore-check` | Create a recovery point or validate it in isolation |
| `rollback` / `restore` | Switch applications or recover data with separate permissions |
| `resume` | Reconcile observed state with the interrupted operation before proceeding |

Verify the launcher and delivery package before reviewing the plan. A local launcher could display the target, impact and recovery point and ask for one confirmation. Backup schedules may have standing authorization. Any additional network exposure or unapproved destructive change requires a new decision.

### What the operator sees

This fictional upgrade plan illustrates the confirmation step.

| Item | Proposed change |
| --- | --- |
| Target | demo-a / trial / orders-a, site identity matches the approval |
| Application | Order service 1.3.0 to 1.4.0 on existing local port 8180 |
| Data | Schema 12 to 13, one nullable column on the orders table. Pause writes and scheduled consumers |
| System | Change one owned service reference. Retain the existing proxy, other services and inbound rules |
| Recovery | A verified release rollback package is registered. Complete and check a fresh backup before migration |
| Admission | Check the business probe, file references, worker ownership and user-facing endpoint. Disable automatic rollback if compatibility evidence is missing |
| Choices | Review differences, export a redacted plan, confirm this plan or cancel. Block confirmation until critical issues are resolved |

**Sites without a database.** The first release lists the required engine, version, dedicated database and grants for the site owner to provide. A later, separately authorized dedicated-instance profile could use an approved redistributable engine or customer-verified media. Check for conflicts with other instances, services, paths and ports. Initialize a new data directory, restricted accounts, startup and backup, then verify reboot behavior before connecting the application. Existing data requires an adoption review and prohibits reinitialization. Application removal preserves databases and attachments by default.

### Preflight

| Area | What can block installation |
| --- | --- |
| Host | Wrong machine, unqualified OS or CPU, missing libraries or unreliable clock. Default to report-only on domain controllers and critical file servers |
| Capacity | Insufficient room for staging, archives, previous release, database temporary files, attachments or a restore drill. A single idle sample cannot establish peak capacity |
| Existing services | Unknown port owner, conflicting service or cross-project path. Report the owner and preserve the running process |
| Permissions | Evaluate installer, service, migration and backup identities separately. Uncertain write access remains unknown until a write probe is approved |
| Database | Wrong instance, database, version, character set, storage engine, migration history, starting schema or recovery capability |
| Business dependencies | Missing DNS, trusted certificates, shares, fonts, printers, models or external APIs. Distinguish required and optional capabilities |
| Offline readiness | Missing plug-ins, libraries, drivers or licensed components with no approved offline path |

Critical unknowns block changes. Bind the plan to the site, host, instance, database, versions, media digest, profile revision and expiry. After authorization acquire instance and shared database locks, then recheck the assumptions. A matching deployment with no drift should require zero changes.

### Applying a plan and surviving interruption

1. **Stage.** Verify the tool through an independent channel. Validate the signed manifest and file digests. Bound extraction size and entry count. Reject traversal, unexpected links, case collisions and overwrites. Use explicit executable paths, controlled environments and argument arrays.
2. **Protect data.** For upgrades, quiesce writes and workers, drain requests and verify a consistent backup. For an initial install confirm ownership and an empty target.
3. **Migrate.** Select one migration owner. Start the candidate on a restricted endpoint with real printing, notifications, payments and background consumers disabled.
4. **Verify.** Probe liveness, database readiness, attachment reads and a project-specific read-only transaction. Use a planned stop/start window if versions cannot coexist.
5. **Cut over.** Prefer a stable ingress. Without a proxy, stop the old service and claim its port. Check the user-facing path before admitting writes and starting a single worker owner. Record the first possible new write.
6. **Reconcile.** Record intent, evidence and retry policy at each step. After interruption compare the service registration, real release, migration history and worker ownership. Stop when evidence conflicts. Avoid replaying an operation with an unknown database or printing outcome.

Windows should retain the old directory when files are locked and update the service reference. Linux and macOS can replace a release reference atomically on the same filesystem. File switching and database migration have independent failure modes. See [Recovery](recovery.md).

## 4. Platform boundaries

| Platform | Supervision | Qualification |
| --- | --- | --- |
| Windows | Service Control Manager, with WinSW as a wrapper candidate. Task Scheduler for backups | Reboot without sign-in, UNC access under the service identity and actual printer queues. Use a separate user agent for desktop functions |
| Linux | One specified systemd distribution first, restricted user and systemd timer | glibc, permissions, mount ordering, shutdown timeout and offline boot. Qualify other distributions and ARM64 separately |
| macOS | LaunchDaemon for system services, LaunchAgent for user sessions, launchd schedules | Test Apple silicon and Intel separately. Sign, notarize and staple external packages before testing on an offline clean Mac |
| iOS / iPadOS | Safari on the intranet first, optional Home Screen shortcut and separate managed native distribution | Internal DNS, trusted HTTPS, sign-in and API compatibility. Test internet isolation separately from complete loss of connectivity |

Windows services run outside interactive desktops. Validate printers, Office automation, shares and certificates under the actual identity. See [Windows services](https://learn.microsoft.com/en-us/windows/win32/services/interactive-services), [systemd](https://www.freedesktop.org/software/systemd/man/256/systemd.service.html), [Apple daemons and agents](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html) and [Apple notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).

**Mobile delivery rules**

- The device accesses an application over trusted intranet HTTPS. Database hosting, host installation and scheduled backups stay on the server.
- Show connectivity status when disconnected. Full offline entry requires a separate design for protected local data, synchronization, idempotency and conflicts. Support compatible APIs, feature switches and corrective releases instead of relying on arbitrary IPA downgrades.
- Consider Custom Apps and device management for named organizations. Manually installed enterprise apps require online trust establishment and periodic revalidation. Prefer the intranet web route for isolated sites. See [Custom Apps](https://support.apple.com/guide/deployment/dep0113f6e18/web) and [enterprise app trust](https://support.apple.com/en-us/118254).

## 5. Trust and responsibility

Supply the verifier or trusted key fingerprint through an independent channel. A key delivered on the same medium is insufficient on its own. Record the minimum accepted version, key rotation and revocation list freshness. Name a person responsible for delivering security updates to disconnected installations.

Resolve credential references locally. Separate administrator, runtime, migration and backup identities. Escrow recovery keys separately with the customer and exercise retrieval. Redact connection strings, passwords, tokens and business content. Keep diagnostics on site by default. [OWASP Secrets Management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)

The developer supplies releases, a qualification matrix, migration notes and recovery evidence. The customer assigns the environment owner, backup custodian, maintenance window and recovery authority. Directory services, RAID, network boundaries and database major upgrades require separate implementation plans.
