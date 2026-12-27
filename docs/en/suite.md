[Home](../../README.md) · [简体中文](../zh-CN/suite.md) · [Verification](deployment.md#verify-before-execution) · [Security](../../SECURITY.md)

# Windows suites · 3.0.0

The public tools run a fictional Node/SQLite desk. A private suite packages Java with MySQL, Python with SQLite or both. Workshop is a fictional ticket and label application with release 1.0.0 and a 1.1.0 update. Toolkit versions are independent of application versions. Use a fresh deployment folder.

## Host and inputs

Use Windows x64, a private local fixed NTFS volume, a dedicated standard account, .NET Framework 4.x, WMI and supported native x64 libraries. Build 17763 is a screening floor. Confirm OS lifecycle, runtime compatibility and available space at each site. Domain controllers, unknown critical checks and port collisions block deployment. Review ordinary file shares and high host load.

Workshop uses two logical CPUs, at least 1 GiB available RAM and 3 GiB free after extraction. Allow additional storage for the live data, chunks, staged copies, old slots, a trial schema and exports. Its initial and maximum JVM heaps are 32 and 192 MiB. Its private MySQL buffer pool is 64 MiB, with 18 connections and an application pool of four. Size production systems using measured demand.

| Component | Loopback example |
| --- | --- |
| Java and Vue | `http://127.0.0.1:23491/` |
| Python and Waitress | `http://127.0.0.1:23492/` |
| Private MySQL | `127.0.0.1:43491` for the app. Administration uses a random local shared-memory channel |
| Print broker | `127.0.0.1:23493` for local app and agent traffic |

Build in a clean checkout using Node.js 24 and the Windows .NET Framework x64 compiler. Follow [key setup](deployment.md) to supply your own `ODK_KEY_FILE` and `ODK_PUBLIC_KEY`. Keep private keys outside all projects and distributions. Retain the same signing identity for updates.

| Variable | Workshop build input |
| --- | --- |
| `ODK_JDK_HOME` and `ODK_MYSQL_HOME` | JDK 25 and MySQL 8.4 Windows x64 distribution roots |
| `ODK_VUE_HOME` | Vue 3.5 package with its license and production runtime |
| `ODK_DEMO_LIBS` and `ODK_FLYWAY_HOME` | Flat classpaths prepared below. Custom Java apps only need the latter |
| `ODK_PYTHON_HOME` and `ODK_PYTHON_PACKAGES` | CPython 3.13 distribution and vetted installed site-packages |
| `ODK_OCR_HOME` and `ODK_OCR_PACKAGES` | Separate CPython 3.12, RapidOCR, ONNX Runtime and offline models. Omit when `ocr` is false |
| `ODK_PWSH_HOME` | Approved portable PowerShell 7 directory. Omit when `pwsh` is false |

```powershell
node --no-addons tools/build-windows.mjs
node --no-addons tools/prepare-workshop.mjs D:\Offline\maven-repository D:\Offline\classpaths
$env:ODK_DEMO_LIBS = 'D:\Offline\classpaths\spring'
$env:ODK_FLYWAY_HOME = 'D:\Offline\classpaths\flyway'
node --no-addons tools/build-suite.mjs workshop
node --no-addons tools/build-suite.mjs workshop --update
node --no-addons tools/package-windows.mjs --suite
```

Set the remaining environment variables before building. The [classpath catalog](../../examples/workshop/libraries.json) pins the example dependencies. Python assembly checks individual files against approved wheel RECORD entries without invoking pip or .pth files. Independently review the installation records, distributions, licenses, native dependencies and models. Missing OS prerequisites require separate operator action.

## Install and operate

1. Authenticate the ZIP and extract into a new private directory. Run `Verify.cmd`. Use `verify --strict` only before adding local settings or data.
2. If needed, copy `suite.site.example.json` to `suite.site.json` before first deployment. Set the site ID, distinct ports, backup interval and optional bare DNS names. Disabled ports and names are `null`. Preserve the installed site settings and media together.
3. Run `Console.cmd`, choose EN and select Preflight then Deploy. Alternative launchers include `Plan.cmd`, `Deploy.cmd`, `Status.cmd`, `Stop.cmd` and `Start.cmd`. Keep the console link private.
4. Add a sample ticket, check the label preview, back up and verify a restore. Upgrade, add another ticket, roll back the program and check that the new ticket remains. Restore the earlier point and verify the historical count.
5. Download the session record on Activity. Full inventory reports from `Inspect.cmd` are separate and private. Stop the instance before moving files.

Select one command at a time. Use `--yes` only after reviewing the target.

```powershell
.\runtime\node.exe --no-addons src/cli.ts suite plan
.\runtime\node.exe --no-addons src/cli.ts suite deploy
.\runtime\node.exe --no-addons src/cli.ts suite status
.\runtime\node.exe --no-addons src/cli.ts suite backup
.\runtime\node.exe --no-addons src/cli.ts suite points
.\runtime\node.exe --no-addons src/cli.ts suite restore-check --point POINT_ID
.\runtime\node.exe --no-addons src/cli.ts suite upgrade --yes
.\runtime\node.exe --no-addons src/cli.ts suite rollback --yes
.\runtime\node.exe --no-addons src/cli.ts suite restore --point POINT_ID --yes
.\runtime\node.exe --no-addons src/cli.ts suite diagnostics
.\runtime\node.exe --no-addons src/cli.ts suite stop
```

## Adapt an approved project

Prepare the input directory outside the repository. Keep real applications, settings, certificates, credentials and data private.

```text
approved-project/
  suite.json
  suite.site.example.json
  devices.json                 optional
  wheels.json                  optional
  application/
    release.json
    migrations/V1__base.sql    every migration in order for Java
    java/app.jar
    java/application.properties
    java/web/index.html
    python/app.py
```

Start from the [policy](../../examples/workshop/suite.json) and [station](../../suite.site.example.json) examples. Set `components` to `["java"]`, `["python"]` or `["java","python"]`. Supply all policy fields, including processor, heap, connection, start and drain budgets. `maxGiB` covers uncompressed SQL and files together. `maxFiles` includes SQLite and attachments. `maxTables` caps InnoDB tables. Optional `wheels.json` lists all approved distribution names including transitive dependencies. See the [default wheel lists](../../tools/python-runtime.mjs).

```json
{"id":"workshop","version":"1.0.0","from":null,"schema":1,"readsThrough":2}
```

`from` is null in the base and the currently deployed application version in an update. `schema` counts consecutive Flyway SQL versions from V1. Python-only projects use zero. `readsThrough` declares the highest tested compatible schema. Preserve all historic scripts byte for byte. SQLite changes belong to the signed application and must also support the previous program. A candidate may run before activation. Disable external side effects.

Replace `workshop` in the build command with your project folder. For subsequent updates use a clean build directory, the original policy and signing identity, and `build-suite.mjs PROJECT --update`. Stage the complete `updates/suite` folder. Keep the original trusted distribution. Runtime, policy and site changes require a separate installation and migration rehearsal.

### Process contract

- Bind to IPv4 loopback. The toolkit verifies listener ownership before sending an authentication header to `GET /api/v1/ops/live` and `GET /api/v1/ops/ready`. Return HTTP 200 and `{"status":"UP","instance":"the injected instance ID"}`. Accept `POST /api/v1/ops/stop` with 202, stop new work, drain SQLite WAL and exit with code zero within the configured budget. Python must also return `{"ok":true}` from `GET /health`.
- Java runs with `java -jar`. The default prefix is `ODK`. Use `X-PREFIX-Ops-Token`, `PREFIX_OPS_TOKEN`, `PREFIX_OPS_INSTANCE` and `PREFIX_OPS_PROBE`. Spring datasource variables and `PREFIX_JDBC_URL`, `PREFIX_DB_RUNTIME_USER` and `PREFIX_DB_RUNTIME_PASSWORD` are supplied. Disable in-app migrations, development login and startup initialization. Use `ODK_WEB_ROOT`, `ODK_DATA`, `PREFIX_UPLOAD_TEMP` and the managed `PREFIX_FILES_*` paths as needed.
- Java probes default to local HTTP. For direct TLS, pin the SHA-256 of `suite-tls/ca.pem` in `tlsCa`. Protect `suite-tls/identity.p12` and include the IP SAN `127.0.0.1`. Inject `ODK_TLS_PASSPHRASE` securely on first start. Windows current-user DPAPI protects subsequent use. Keep secrets out of shell history.
- Python runs the signed entry under `-I -B -X utf8`. Persist files under `ODK_DATA`. Use `ODK_PORT`, `ODK_OPS_TOKEN`, `ODK_OPS_INSTANCE` and `X-ODK-Ops-Token`. Invoke bundled helpers by their absolute `ODK_NODE`, `ODK_PYTHON`, `ODK_OCR_PYTHON` and `ODK_PWSH` paths.
- Honor `ODK_ISOLATED=1`, `ODK_PHYSICAL_PRINT=0` and `ODK_NETWORK_WRITES=0`. These flags are application contracts. They cannot contain arbitrary code. Never automatically consume historical print jobs during startup.

## Import and recovery

- **Seed** a new deployment using a reviewed `suite-inbox/source.sql` and optional complete `suite-inbox/assets/{java,python}/` tree. Java requires a matching Flyway history. Provide standalone InnoDB DDL and inserts without database selection, DROP, locks, triggers, routines, views, cross-database references or client commands. Python alone needs the asset tree. Stop upstream writers and checkpoint WAL at the source. Compare `suite seed-info` with an independently trusted digest and use `suite seed --expect HASH --yes`. An included tree replaces the candidate asset tree. Without one the current files are preserved.
- **Upgrade** quiesces writers, saves a guard point and rehearses a restore into a random trial schema. Check table counts, columns, sequences, checksums and Flyway history. A temporary identity migrates a separate candidate. Failed signature, compatibility or readiness checks prevent activation. After an interruption, inspect the media, disk and recovery points. `suite resume --yes` reconciles the committed pointer. Incomplete provisioning and ambiguous database state need manual review.
- **Back up** automatically while the supervisor is running. `backupMinutes` accepts 15–10080 minutes. Budget downtime for drain, capture, checks and restart. Each 4 MiB object is authenticated and reusable. SQLite integrity, foreign keys and non-empty transaction sidecars are checked. `restore-check` authenticates streams and imports SQL into an isolated schema. A full restore also recreates and checks SQLite files.
- **Rollback** preserves current data and requires a compatible prior program. **Restore** makes a copy at the selected checkpoint. Stopped maintenance returns to a stopped instance. Older databases, pending slots and checkpoints are retained. Manage retention separately. Never delete active database files.
- **Transfer** requires the same signed stack, station and all referenced signed editions. Deploy an isolated receiving installation. Run `suite receiver-init --yes` there. Move only `.onsite/transfer/receiver.pub` to the sender as `recovery/receiver.pub`. Verify its fingerprint independently. Run `suite export-point --point ID --expect RECEIVER_SHA256` at the sender. Transfer `.onsite/transfer/outbox/ID.odkx3` to the recipient's `recovery/`. Check the sender-provided archive hash over a separate trusted channel. Use `suite import-point --point ID --expect PACKAGE_SHA256 --yes`, rehearse, then explicitly restore. Do this before losing account access. Use a reviewed logical import for different station bindings.
- Protect print receipts, DNS zones, gateway settings, keys, certificates, browser drafts and unmanaged files separately. App rollback never rewinds the local print ledger. Reconcile devices and pending jobs before enabling hardware on another host.

## Handover

`suite service-plan` prints a Windows service proposal. Use the original provisioning identity with the required logon right and DPAPI access. Process recovery is bounded. Administrators configure SCM recovery for supervisor loss. Validate reboot, credential rotation, shutdown and unattended start separately.

`suite network-plan --bind 192.168.20.40 --port 443` prints a Caddyfile. Use `--format dns` for A records, `--format hosts` for a hosts fragment and `--format rollback --previous 192.168.20.41` for the original address. The default binds only to loopback port 9443. Supply `gateway.pem`, `gateway.key` and, for an HTTPS upstream, `upstream-ca.pem`. Review authoritative DNS, old zones, TTLs, certificate trust, browser-origin storage and reversal before cutover. No resolver, firewall, trust store or running proxy is changed.

Use **Queue proof** on the Python page, then `suite agent list --device proof-01`. Use the actual ID with `suite agent once --device proof-01 --job sample-1`. No driver is called for proofs. Claims are single use. Reconcile interrupted claims manually with `suite agent resolve --device ID --job JOB --decision verified` or `void`. Physical output requires a separately approved signed `devices.json`, an interactive desktop, a named local queue and `--confirm-paper` matching the job ID. The built-in adapter handles a single short text label with millimetre dimensions and offsets. `submitted` means submitted to the driver only. Remote agents, barcode layouts and physical calibration require separate work.

[Device contract](../../src/suite/printing.ts) · [Python sample](../../examples/workshop/python/app.py) · [Qualification](roadmap.md)
