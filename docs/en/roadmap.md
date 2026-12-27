[Home](../../README.md) · [简体中文](../zh-CN/roadmap.md) · [Architecture](architecture.md) · [Recovery](recovery.md)

# Implementation and qualification

## 3.0.0 suite exercises

- Windows x64 local simulations covered combined, Java-only and Python-only deployments. Flyway migrated V1 to V2. Rollback retained five tickets and three labels. An earlier restore returned four tickets and two labels. A failed Python candidate left the committed application and data pointer unchanged.
- The larger exercise used 4,104 managed files, two SQLite databases, a 201 MiB synthetic repeated-content file and a 40,325,999-byte logical SQL stream. Repeated bytes exercise block reuse. Savings on real data will vary. A running Python-only instance created a verified point after a real 15-minute interval.
- Local exercises covered loopback HTTPS, rejected unauthenticated probes, synthetic OCR, print deduplication, process restart and the browser console. No service registration, DNS or firewall change, or physical printing. Separate qualification is needed for native mobile clients, production applications and loads, independent hardware, OS dependency installation and power loss.

See the [suite guide](suite.md). Classic qualification history follows.

## Evidence and limits in v2.0.0

| Area | Observed | Still to qualify |
| --- | --- | --- |
| Windows x64 | Two local fictional projects, startup, shutdown, backup, restore and readiness | Clean OS, physical disconnection, service registration and unattended reboot |
| Java, Vue and MySQL | 1.0.0 to 1.1.0 with a nullable column. Seventeen additional tickets and files survived application rollback and new-schema restoration. An incorrect health route triggered automatic fallback | Real app compatibility, large datasets, sudden power loss and physical replacement host |
| Node and SQLite | Create, ship, receive and search. Recovery switched from seven records to six and back with the same seven-record digest | Independent operator, sustained load and business version migration |
| Linux, macOS and mobile | Listener parser fixtures, service template escaping and a 390-pixel browser viewport | Native build, service and restore trials, notarization and device HTTPS access |

The original estimates and prospective acceptance cases guide future rollouts. A rehearsal cannot establish a production service level or tenfold performance gain.

## 1. Sequence for a solo developer

Deliver a complete Windows Java example and demonstrate recovery first. Change the application stack to Node.js, then change the operating system. These separate trials identify which differences belong to the application, runtime and host.

| Phase | Scope | Exit criteria | Person-days |
| --- | --- | --- | ---: |
| P0 Contracts | Pin the first OS and CPU profile. Define manifests, site profiles, error codes, permissions, and two sample versions | One application describes two sites. Invalid fields, wrong sites and incompatible versions are rejected | 2–3 |
| P1 Read-only tools | Offline verification, inventory, plans and redacted reports | A standard user can inspect. Unknown critical items block changes with a clear reason | 3–5 |
| P2 First install | Windows x64 offline bundle with tool runtime, Java runtime, sample JAR and approved service adapter. Connect to pre-provisioned MySQL | Installation with no public internet or development tools. Unattended reboot succeeds and repeat deployment changes nothing | 5–8 |
| P3 Recoverable upgrade | Migration locks, consistent attachments, scheduled backup, journal, application rollback and isolated restore | Upgrade, interruption, 17-order exercise and clean replacement host restore succeed | 6–10 |
| P4 Second project and platform | A Node.js example with a native dependency, one Linux x64 distribution and systemd. Cross-check both applications | Two projects and two platforms share one engine. Only the site profile and appropriate package change between sites | 5–8 |
| P5 Apple delivery | macOS arm64 signing, notarization and launchd. iPhone and iPad intranet access, certificate trust and API compatibility | Offline installation and recovery on a clean Mac. Mobile business flow passes on a LAN without internet access | 5–9 |
| P6 Release and handover | Review dependency licenses, signing, support matrix, upgrade notes, risks and operator instructions | Another operator independently installs, checks, restores and diagnoses the application | 3–5 |

**Assumptions**　One full-time developer, existing sample apps, isolated hardware, a database and a test network. P0–P3 total 16–26 person-days. P0–P6 total 29–48. Estimates include development and targeted qualification. Procurement, account approvals, customer scheduling and native iOS development are additional. Claim platform support only after the exact combination passes.

### Investment decisions

- **After P1**, if the only host is a protected domain controller or dependencies are incompatible, report the blockers and identify alternative hosts before scheduling installation.
- **After P3**, extract remaining project-specific behavior if the next project requires a copy of the engine. If the recovery drill exceeds the customer's target, revise the backup design before a pilot.
- **After P5**, scope native mobile work only where local workflows or device integration justify it. Estimate containers, multiple hosts, high availability and additional database engines separately.

## 2. Current layout

See [architecture](architecture.md) and [project integration](deployment.md).

## 3. Qualification cases

Select cases relevant to each subsequent change. Customer-site operations require their own authorization and maintenance arrangements.

| ID | Scenario | Observable result |
| --- | --- | --- |
| A01 | Clean host without internet, developer laptop powered off | Offline installation succeeds, another LAN client connects, no dependency retrieval is needed |
| A02 | Altered media, bad signature or wrong release | Stop before system changes and identify the failed object |
| A03 | Port collision, low disk space, denied access or domain controller | Give specific remediation steps and preserve existing processes and configuration |
| A04 | Repeat install, concurrent clicks and two instances on one host | Matching state is a no-op. Conflicting changes serialize. Instances remain separate |
| A05 | Interruption after a migration commit | Check real migration history before resuming. No replay of committed steps |
| A06 | Candidate fails health checks | Switch back only under approved compatibility conditions. Otherwise protect the current data |
| A07 | Failure after 17 new orders | Preserve all records, totals and files without duplicating side effects |
| A08 | Backup destination offline, missed job or damaged backup | Identify the last successful copy and exposed interval. Alert and retain the verified recovery point |
| A09 | Restore to another clean host | Recover keys, data, files, service and key workflows without the original developer computer. Record actual duration |
| A10 | Unattended reboot | Services return. Desktop-only dependencies report their actual availability |
| A11 | Same JAR at two customers, followed by a Node.js project | Record changed files, time and reused modules. Site differences do not enter the engine |
| A12 | iPhone on a LAN without internet, then completely disconnected | Verify trusted HTTPS and critical screens. Show unavailable functions and prevent silent order loss |
| A13 | Prior client against upgraded service | Exercise API compatibility, sessions, fields and messages without requiring an immediate mobile downgrade |
| A14 | First use of signed package on a clean Mac | Verify offline installation, permissions, startup and recovery per CPU and OS |
| A15 | Export diagnostics | Use fictional sensitive markers to check logs, plans and errors for leakage |

## 4. Measure delivery efficiency

Compare manual and automated paths using the same sample data, isolated machine and initial state. Time first install, repeat upgrade and recovery separately. For repeatable cases record at least three trials, the median, range and failure count. Separate cold runs from warm-cache runs.

| Metric | Measurement |
| --- | --- |
| Operator effort | Minutes spent interacting, reviewing and handling exceptions |
| End-to-end time | Materials ready to completed business acceptance. Track package preparation separately |
| Write outage | Write freeze through reopening |
| Recoverability | Latest recoverable point, measured recovery time and missing or duplicated records |
| Site reuse | Core code changes, site-specific fields and new adapters required for each customer |

A drop from 60 to 6 minutes of operator work saves a factor of ten. If total elapsed time drops from 90 to 45 minutes, delivery is twice as fast. Report delivery efficiency, recovery speed and application performance separately.

## 5. GitHub and private delivery

| Location | Intended content | Exclusions |
| --- | --- | --- |
| Shared repository | Bilingual docs, shared engine, fictional examples, support matrix and approved license | Customer identifiers, screenshots, internal addresses, actual profiles or business source |
| Toolkit releases | Reviewed generic executables, hashes, signatures, bill of materials and upgrade notes | Customer packages, restricted runtimes, private keys and backups |
| Private customer storage | Site inventory, authorized apps, acceptance evidence and recovery materials | Other customers' content and publisher signing keys |
| Customer credential store | Site credentials and separately escrowed recovery keys | Plaintext copies on delivery media or in the repository |

The public MIT repository contains generic source. Windows tools distribute the reviewed Node runtime and its notices. Full Java stacks and operational data remain private.

**Future software release.** Use generic code and synthetic fixtures. Separate checks from production signing. Review third-party Actions, pin full commits and grant minimum task permissions. Record OS, CPU, dependencies and actual qualification evidence for each candidate. Keep public workflows disconnected from customer production networks. [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use) · [Push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection)

## 6. Customer handover

1. A signed offline bundle for the target, independent verification instructions and an exact support matrix.
2. A site plan identifying who approves changes, who executes them and which dependencies the customer maintains.
3. A one-page operator guide covering start, stop, health, backup status, recovery and diagnostics.
4. Migration reconciliation, restart evidence, business acceptance and known limitations.
5. A verified release rollback package, independent data backup location, recovery key custody and measured recovery performance.

The final exercise belongs to the customer operator. With the developer's computer offline, the operator checks the service, restores it in isolation and identifies the appropriate incident contact using only the handover materials.
