[Home](../../README.md) · [简体中文](../zh-CN/deployment.md) · [Recovery](recovery.md) · [Security](../../SECURITY.md)

# Operator and build guide · 3.0.0

See the [Windows suite guide](suite.md) for combined projects. This page covers classic projects and public package verification. `Console.cmd` detects the project profile. Check its identity before installation and recovery.

## Choose the package

The public Windows x64 ZIP includes Node 24, SQLite, four .NET Framework helpers, the source and fictional examples. The Java profile needs a separate private build. Never place an existing application directory, real site configuration, report, key or backup in the public release.

Use a private, writable NTFS fixed drive on Windows x64 with .NET Framework 4.x, local WMI and any required native x64 libraries. Prefer a short folder such as `D:\Apps\Desk`. Avoid network drives, synced directories, links and shared folders. Use a standard user and preserve that account. Review the [component inventory](../../THIRD_PARTY.md).

| Screen | CPU | Available RAM | Free storage after extraction | Ports |
| --- | ---: | ---: | ---: | --- |
| Generic inspection | 2 | 2 GiB | 20 GiB | 8080 |
| Node sample | 1 | 0.5 GiB | 1 GiB | 18527 |
| Java sample | 2 | 0.75 GiB | 1 GiB | 18427, 33427 |

Windows screening uses build 17763 as an initial floor. Check actual runtime compatibility, workload, database growth and restore capacity separately. The tool blocks deployment on detected domain controllers, incomplete critical evidence or busy ports. Review existing file shares and workload with the operator. It does not evict listeners or change firewall or service settings.

## Verify before execution

Obtain the ZIP, `.zip.sha256` and `.zip.sha256.sig`. Validate the publisher key through an independent trusted channel. The v3.0.0 Ed25519 public-key SHA-256 over DER SPKI is `5c8bf3ff002e299729b21baaeaf099f6e55082d02edca42041401634070fc0be`.

Use a previously trusted checkout and Node installation, with the archive and its sidecars in the current directory. Adjust paths as needed. A machine without Node can use the native hash comparison against a separately authenticated digest after the signing workstation verifies the signature.

```powershell
$zip = '.\onsite-deploy-kit-v3.0.0-windows-tools.zip'
Get-FileHash -LiteralPath $zip -Algorithm SHA256
node --no-addons .\tools\verify-release.mjs $zip .\keys\release.pub
```

Extract the whole ZIP to an empty folder. From that folder, `.\runtime\node.exe --no-addons src/cli.ts verify --strict` checks the original file set including the signed Windows inventory. Run it before creating any local files. **Verify.cmd** checks listed files while permitting instance state and reports. Replaced application update media will differ from the original inventory. Authenticate the new update with `plan --for upgrade`.

## Operate a local instance

- **Inspect.cmd** creates timestamped JSON, Chinese and English reports in `reports/`. Keep them private. Inspection writes reports only. On Windows, `inspect --drive D --ports 18427,33427 --out reports` changes the target. Unix supports CPU, memory, disk, ports and output options.
- **Node-Plan.cmd** or **Plan.cmd** screens the selected profile. For a new site copy `node.site.example.json` to `node.site.json` or `site.example.json` to `site.json` before deploying. Use unique lower-case site IDs and distinct TCP ports 1024–65535. `backupMinutes` accepts 15–10080. The default is 1440. Site settings and base assets bind the data. Preserve the exact original settings once installed.
- **Node-Deploy.cmd** or **Deploy.cmd** asks for `Y` and reuses matching data on subsequent runs. Open the displayed loopback URL after `READY`. Use the matching **Status**, **Stop**, and **Start** launchers. Wait for `STOPPED` before moving data or signing out.
- In an extracted Windows bundle, prefix the commands in this guide with `.\runtime\node.exe --no-addons src/cli.ts`. Use `node-app` before Node operations. An authorized `deploy --yes` bypasses the interactive prompt only. For Java, inspect `plan --for upgrade`, then bind execution to the printed digest with `apply --for upgrade --expect HASH --yes`. The private worker rejects a changed or expired request.
- `diagnostics` and `node-app diagnostics` emit a narrow JSON summary. Review it before sharing. A warning or overdue copy yields exit 2. For ordinary commands, 0 means success, 1 error or reverted candidate, 2 cancellation or non-ready status, 3 blocked. For inspection, 2 indicates review.
- [Recovery procedures](recovery.md) cover interruption, scheduled copies, signed updates and deliberate data restoration. Never run two copies against the same state or reuse a v0.2.0 database directory.

## Prepare a Windows build

Use an audited clean checkout, local Node 24 x64 with its adjacent LICENSE, Windows tar and the Framework64 C# compiler. Run as the publishing identity. Keep the key directory private, outside source and release folders. Replace sample paths. Initialize a **new** publisher once. For later builds, set the same two variables and skip `init`. The distributed public key alone cannot sign updates.

```powershell
$env:ODK_KEY_FILE   = 'D:\private-build\publisher.dpapi'
$env:ODK_PUBLIC_KEY = 'D:\private-build\publisher.pub'
node tools/build-windows.mjs
node tools/signing.mjs init
node tools/package-windows.mjs --tools
```

For a full private package, use the same approved workspace and identity. The sample expects a JDK with jlink, MySQL 8.4 x64 including mysqldump, a Vue distribution and Connector/J. The middle command builds the sample 1.1.0 update and is optional.

```powershell
$env:ODK_JDK_HOME   = 'D:\inputs\jdk'
$env:ODK_MYSQL_HOME = 'D:\inputs\mysql'
$env:ODK_VUE_HOME   = 'D:\inputs\vue'
$env:ODK_JDBC_JAR   = 'D:\inputs\mysql-connector-j.jar'
node tools/build-stack.mjs
node tools/build-update.mjs
node tools/package-windows.mjs
```

Outputs under `dist/` include a clean folder, archive, exact SHA-256 line and detached signature. Keep a copy of the exact archive, its sidecars, site file and any later signed update separately. Compile only on a build host. Use a new checkout when inputs change. The full package is private until all redistribution and source obligations are reviewed.

## Adapt a Java project

Replace the sample stack build with `node tools/build-stack.mjs D:\inputs\my-project`. Supply the four local inputs below. A self-contained JAR provides its own JDBC driver. Vue and JDBC environment variables are only needed for the bundled example. For a real upgrade use `node tools/build-update.mjs D:\inputs\next-app D:\inputs\change.json`. Never run the demo recipe on a customer application.

| Input | Contract |
| --- | --- |
| `project.json` | Follow the [example](../../examples/field-desk/project.json). Use a three-part numeric version. Optional `maxHeapMiB` takes an integer from 64 to 4096, default 128. Allow another 384 MiB in the memory floor. Measure actual needs separately |
| `app.jar` | Executable JAR with all dependencies including JDBC. Honor `SERVER_ADDRESS`, `SERVER_PORT`, `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD`. Disable remote configuration, telemetry and automatic migrations |
| `web/` | Compiled offline assets including `index.html`. Serve them from Java on the same origin. `ODK_WEB_ROOT` and `SPRING_WEB_RESOURCES_STATIC_LOCATIONS` point to the assets. Use relative resources and API paths |
| `schema.sql` | Single-database UTF-8 bootstrap executed once in a new `onsite_app`. Do not change schemas, access external files or manage accounts. No existing customer database access |
| Readiness | `GET /` must return HTML with an HTML root element. The configured health path must return HTTP 200 and `{"status":"UP"}` only with a working database. Default path `/health/ready`. The Java startup check allows 75 seconds |

Only the bundled Field Desk application was exercised. Qualify other projects individually for environment mappings, JDK modules, SQL compatibility, startup time, heap size and static assets.

Use `ODK_UPLOADS` for the controlled file directory, `ODK_APP_VERSION` for health reporting, and `ODK_SHUTDOWN_FILE` as a request to drain writes and exit promptly. Java is given ten seconds for cooperative shutdown. Review startup logic, offline behavior and permissions before using arbitrary project code.

## Adapt a Node project

Use [Parcel Desk](../../examples/parcel-board/app.mjs) as a contract. Provide `project.json` with `id` and three-part `version` and a trusted `app.mjs`. Implement synchronous `install(db)` for the initial transaction, synchronous `check(db)` for a read-only readiness probe, and `handle(req,res,db)` for same-origin routes including `GET /`. Bundle reviewed static assets. The toolkit owns `GET /health/ready` and requires `X-Onsite-App: 1` for non-GET requests. No shell hooks, package installation or external native addons are required.

Place the reviewed project in `node-project/` for a local source run or use `node tools/package-windows.mjs --node-project D:\inputs\my-node-app`. Keep dependencies self-contained. SQLite state is bound to the exact project tree. A different application version needs an independently designed data migration.

## Linux, macOS and approved services

Build on the target CPU and OS family with a self-contained Node 24 distribution. Set `ODK_NODE_LICENSE` to its full license file. Run `node tools/package-node.mjs` with an optional project directory. Inspect dynamic linkage and bundle contents. The native tarball and digest require separate approval. On the Windows signer run `node tools/sign-archive.mjs ARCHIVE APPROVED_SHA256`, then verify with the standard verifier. A detached signature does not provide Apple notarization. Keep native platform protections enabled.

After verification, use `sh onsite.sh node-app plan`, `sh onsite.sh node-app deploy` and `sh onsite.sh node-app stop`. A service manager can run `node-app serve` in foreground after initial provisioning. The native service templates are printed by `node-app service-plan`. Windows also offers `service-plan` for Java. Review the exact account, directory permissions, service logon rights, user-session lifetime and startup dependencies separately. No automatic registration occurs. See [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) and [Apple launchd jobs](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html).
