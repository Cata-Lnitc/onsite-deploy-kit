# Onsite Deploy Kit

[简体中文](README.zh-CN.md) · [Download v3.0.0](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v3.0.0) · [Suite operator guide](docs/en/suite.md) · [Verification and builds](docs/en/deployment.md) · [Changelog](CHANGELOG.md)

Prepare a private deployment on a trusted build machine. Bring the application, runtimes and recovery procedures to an offline host. Inspect the host, install a local instance, verify a checkpoint and rehearse an upgrade without fetching packages on site.

| Goal | Starting point | Contents |
| --- | --- | --- |
| Try a complete workflow | Public `windows-tools.zip` and its two signature sidecars | Windows x64 console, bilingual inventory, Node.js 24, SQLite and a fictional parcel desk |
| Deliver Java, Python or both | Build `windows-suite` locally with the [suite guide](docs/en/suite.md) | Existing-data import, Flyway, multiple SQLite files, chunked recovery, signed updates, coordinated rollback and label proofs |
| Maintain a classic Java or standalone Node app | [Classic deployment guide](docs/en/deployment.md) | Existing CLI contracts. Keep old installations with their original tools and recovery files |

## Try the Windows release

1. [Verify the ZIP](docs/en/deployment.md#verify-before-execution) using an independently trusted key and verifier. Extract to an empty private NTFS folder. Keep previous installations separate.
2. Run `Verify.cmd`, then `Console.cmd`. The browser console listens on loopback. Keep the terminal open and the temporary link private. Choose **EN** for English.
3. On **Overview**, run **Preflight** and check the host role and ports. Choose **Deploy**, then **Open app**. The sample listens at `http://127.0.0.1:18527/` by default.
4. Add a sample parcel, stop the app and open **Recovery**. Back up and verify a restore. Manual maintenance of the Node example requires a stopped instance. After a restore, start the app and check the parcel.
5. Download the session record under **Activity**. Closing the console leaves the managed app running. Stop it separately to release its port.

Run `Inspect.cmd` for the full English, Chinese and JSON host reports. Keep them private. The separate acceptance record contains only selected status and operation fields.

## Operating model

- Use a dedicated, unprivileged account and private local folders. Domain controllers and inconclusive critical checks block deployment. Application listeners use loopback.
- A suite update pauses writers and rehearses a checkpoint. Migrations run on a new copy. The committed pointer changes only after the group passes authenticated readiness checks. Plan a maintenance window.
- **Roll back** keeps recent writes and requires a compatible previous application. **Restore data** selects a specific historical copy. Check its timestamp and identifier first.
- Scheduled capture runs while the supervisor is online. Drain SQLite WAL before capture. Arrange a receiver and rehearse encrypted transfers while the original account still works.
- Service installation, DNS, HTTPS gateways and physical printing need separate on-site approval and acceptance. The default print device only acknowledges proofs.

## Developer quick start

```powershell
node --no-addons src/cli.ts --help
node --no-addons tools/build-windows.mjs
node --no-addons src/cli.ts console
```

Use Node.js 24 and the Windows x64 .NET Framework compiler for this source workflow. Linux and macOS have source paths for inventory and Node projects. iOS is a browser client. Test physical network isolation, host-to-host recovery, service reboots, devices and business load on their target systems.

[Architecture](docs/en/architecture.md) · [Classic recovery](docs/en/recovery.md) · [Qualification](docs/en/roadmap.md) · [Security](SECURITY.md) · [Components](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)
