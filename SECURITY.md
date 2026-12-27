# Security and privacy

## Supported release

The 3.0.x line targets isolated, single-host deployments. The public Windows package contains a fictional Node/SQLite example. Private suites and classic Java packages are built separately. Use a dedicated, non-administrative operator account and private local storage. Install into a clean directory and keep older tools, state and configuration together.

## Suite and console safeguards

- The console binds only to an ephemeral IPv4 loopback port. Keep the session link, browser session, terminal and launch environment private. Each action requires a matching browser origin, bearer token and short-lived confirmation. Close the console explicitly after use. An operator with access to the same account or writable code is trusted.
- Review every dependency, wheel RECORD, executable, SQL input and site policy before signing. Embedded key checks supplement independent verification. Protect the build system, publisher identity and local configuration. No deployment tool can sandbox an arbitrary trusted application by setting environment variables.
- Suite indexes and objects use AES-256-GCM, a current-user protected key and site-bound metadata. Equal blocks are observable within one vault. The live database, print ledger, assets, site configuration and staging inputs need OS permissions, encrypted volumes and protected off-host copies. Keep the print ledger separate from business restores. Reconcile pending physical jobs before any hardware change.
- Independently verify both the receiver and archive fingerprints. A transfer authenticates its contents to the recipient. The trusted transfer fingerprint is what binds the sender to that file. Rehearse on a separate installation while both accounts remain available.
- A local gateway is optional. Review authorization, DNS records, certificate trust, upstream ownership and exposure before publishing anything. Restrict all administration endpoints to the application host. Never expose the console, print broker, private databases, simulator or application health endpoints.
- A scheduled capture intentionally pauses writers. Plan storage for active data, historical copies, a new slot, an isolated SQL trial, staging and off-host export. Keep transaction history and operating-system recovery material under a separate retention policy.

## Trust boundaries

- Verify the outer archive with a **separately trusted** public key, verifier and runtime. The public key inside untrusted media cannot establish its own authenticity. Windows package inventories and Java updates use detached Ed25519 signatures. They are distinct from OS executable signing. See the [procedure and key fingerprint](docs/en/deployment.md).
- Site configuration selects local ports and policies. The application itself is trusted executable code. Audit custom JARs, startup SQL, Node modules, dependencies and network behavior before building. There is no application sandbox. Keep the entire installation directory protected against other writers.
- The Windows inspector uses local counters, WMI, selected installed-product information and the local TCP table. Unix collection reads local OS data. Full reports can reveal devices, software, configuration and sampling times. Keep reports and logs private. Review even filtered `diagnostics` output before sharing.
- Java has a private MySQL data directory and random local administration channel. Setup, backup, migration and application identities have different rights. The bundled JDBC example requires transport encryption with a local server certificate. It does not independently verify server identity. Use a trusted single-user host.
- Classic Node SQLite snapshots are **unencrypted files** in a restricted folder. Use protected encrypted storage. A local digest detects changes when its receipt is trusted. It provides no protection from an attacker who can replace both. Preserve copies outside the primary disk.
- Java checkpoints use authenticated encryption with current-user DPAPI key wrapping. The separate receiver workflow uses a recipient RSA key and OAEP with SHA-256. Authenticate receiver and transfer file digests out of band. A person with access to the receiver public key can construct encrypted input. Import only a known export from a trusted sender. Recovery must be rehearsed before account or disk loss.
- Keep publisher keys separate from installation state. Loss of an update signing identity requires a new independently trusted base distribution. Plan operational recovery and key custody before production use.

## Access from mobile clients

The demos have no built-in user authentication and listen only on `127.0.0.1`. A local user may still reach the application. Never expose the examples directly to a network. A cross-origin request header check is not an identity system.

For an approved Node project, an operator may place an authenticated HTTPS reverse proxy on the same host. Before first deployment set `publicOrigin` in `node.site.json` to an exact origin such as `https://desk.example.invalid`, without a trailing slash. Preserve the expected Host and Origin headers. Require access control, trusted certificates, limited network scope, session protection, request limits and audit review at the gateway. This value does not create a proxy, open a port, install certificates or enable offline mobile data entry. Java customer projects need their own reviewed access policy. Native iOS installation is outside this release.

## Reporting

Use GitHub private vulnerability reporting if enabled, or request a private channel from the maintainer without exposing details. Never put credentials, business data, real inventory, private archives or exploit details in a public issue. Include a minimal synthetic reproduction, affected version and expected behavior in the private report.

[中文操作指南](docs/zh-CN/deployment.md) · [中文恢复指南](docs/zh-CN/recovery.md)
