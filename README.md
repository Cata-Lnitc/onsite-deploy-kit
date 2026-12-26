# Onsite Deploy Kit

[简体中文](README.zh-CN.md) · [Download v2.0.0](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v2.0.0) · [Operator guide](docs/en/deployment.md) · [Recovery](docs/en/recovery.md)

**Offline application deployment for a single host.** Inspect a machine, preview a change, run a private database, and check a recovery point before switching data. The CLI runs TypeScript directly on Node.js 24 with zero production npm dependencies.

| Profile | What you get | Where to start |
| --- | --- | --- |
| **Windows tools** | Bilingual host inventory, Node.js, SQLite and a fictional parcel desk | [Signed Windows x64 download](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/download/v2.0.0/onsite-deploy-kit-v2.0.0-windows-tools.zip) |
| **Windows Java** | JAR, static Vue files, a private MySQL 8.4 instance, signed updates, migration and rollback | [Build locally with approved inputs](docs/en/deployment.md) |
| **Linux and macOS** | Node/SQLite source adapter, inventory, native packaging and service templates | [Build on the target platform](docs/en/deployment.md). Native qualification pending |
| **iPhone and iPad** | Responsive browser client through an operator-managed, authenticated HTTPS gateway | [Networking limits](SECURITY.md). Physical devices pending |

## Try the Windows release

1. Download the `windows-tools.zip` archive and both sidecars from the [release page](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v2.0.0). Follow the [verification procedure](docs/en/deployment.md) before launching. The GitHub source archive contains source only.
2. Extract to a private, writable local NTFS directory. Run **Verify.cmd**. Use **Inspect.cmd** for a local report or **Node-Plan.cmd** for the demo's specific resource and port checks.
3. Double-click **Node-Deploy.cmd**, review the plan, type `Y` and wait for `READY`. Open [Parcel Desk](http://127.0.0.1:18527/) on the same machine. Register a fictional sample and advance its status.
4. Run **Node-Stop.cmd**, then **Node-Backup.cmd** and **Node-RestoreCheck.cmd**. Use **Node-Start.cmd** to resume. Manual SQLite maintenance requires a stopped instance.

The example listens only on IPv4 loopback. It does not register services, open the firewall or connect to an existing database. Other local users can reach the demo. Use synthetic data on a trusted machine.

## Developer quick start

Use a trusted Node 24 distribution with native TypeScript and SQLite support. On Windows, first build the C# helpers with `node tools/build-windows.mjs` on an x64 machine with the .NET Framework compiler. Linux and macOS use `sh onsite.sh` as a launcher.

```sh
node --no-addons src/cli.ts --help
node --no-addons src/cli.ts inspect --ports 18527 --min-cpu 1 --min-memory 0.5 --min-disk 1
node --no-addons src/cli.ts node-app plan
node --no-addons src/cli.ts node-app deploy
node --no-addons src/cli.ts node-app status
node --no-addons src/cli.ts node-app stop
```

### Java release lifecycle

A private build adds the Field Desk example at `127.0.0.1:18427` and a separate MySQL listener at `127.0.0.1:33427`. The sample update changes the **application** from 1.0.0 to 1.1.0 while the **toolkit** stays at 2.0.0.

```text
plan → deploy → backup → restore-check
plan --for upgrade → upgrade → status → rollback
points → restore-check --point ID → restore --point ID --confirm ID
```

A rollback keeps newer rows and compatible schema additions. Restoring data creates a separate database and attachment directory. Local Java recovery uses Windows current-user protection. For an independent receiver, prepare and verify a [recipient-bound export](docs/en/recovery.md) before losing access to the original account.

## Scope and evidence

Windows x64 local exercises covered both fictional apps, a signed schema addition, a failed readiness check, application rollback, database restoration and attachment reconciliation. Linux/macOS parser fixtures and service templates do not establish native service or reboot support. The [qualification matrix](docs/en/roadmap.md) records remaining work.

[Architecture](docs/en/architecture.md) · [Security and privacy](SECURITY.md) · [Third-party components](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE)
