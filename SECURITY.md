# Security and privacy

## Supported release

The 2.0.x code line targets isolated single-host deployments. The public Windows package contains a fictional Node/SQLite example. The Java stack is built separately. Use a dedicated, non-administrative operator account and a private local filesystem. Keep older tools, state and configuration together. Never install 2.x over a 0.x instance.

## Trust boundaries

- Verify the outer archive with a **separately trusted** public key, verifier and runtime. The public key inside untrusted media cannot establish its own authenticity. Windows package inventories and Java updates use detached Ed25519 signatures. They are distinct from OS executable signing. See the [procedure and key fingerprint](docs/en/deployment.md).
- Site configuration selects local ports and policies. The application itself is trusted executable code. Audit custom JARs, startup SQL, Node modules, dependencies and network behavior before building. There is no application sandbox. Keep the entire installation directory protected against other writers.
- The Windows inspector uses local counters, WMI, selected installed-product information and the local TCP table. Unix collection reads local OS data. Full reports can reveal devices, software, configuration and sampling times. Keep reports and logs private. Review even filtered `diagnostics` output before sharing.
- Java has a private MySQL data directory and random local administration channel. Setup, backup, migration and application identities have different rights. The bundled JDBC example requires transport encryption with a local server certificate. It does not independently verify server identity. Use a trusted single-user host.
- SQLite snapshots are **unencrypted files** in a restricted folder. Use protected encrypted storage. A local digest detects changes when its receipt is trusted. It provides no protection from an attacker who can replace both. Preserve copies outside the primary disk.
- Java checkpoints use authenticated encryption with current-user DPAPI key wrapping. The separate receiver workflow uses a recipient RSA key and OAEP with SHA-256. Authenticate receiver and transfer file digests out of band. A person with access to the receiver public key can construct encrypted input. Import only a known export from a trusted sender. Recovery must be rehearsed before account or disk loss.
- Keep publisher keys separate from installation state. Loss of an update signing identity requires a new independently trusted base distribution. Plan operational recovery and key custody before production use.

## Access from mobile clients

The demos have no built-in user authentication and listen only on `127.0.0.1`. A local user may still reach the application. Never expose the examples directly to a network. A cross-origin request header check is not an identity system.

For an approved Node project, an operator may place an authenticated HTTPS reverse proxy on the same host. Before first deployment set `publicOrigin` in `node.site.json` to an exact origin such as `https://desk.example.invalid`, without a trailing slash. Preserve the expected Host and Origin headers. Require access control, trusted certificates, limited network scope, session protection, request limits and audit review at the gateway. This value does not create a proxy, open a port, install certificates or enable offline mobile data entry. Java customer projects need their own reviewed access policy. Native iOS installation is outside this release.

## Reporting

Use GitHub private vulnerability reporting if enabled, or request a private channel from the maintainer without exposing details. Never put credentials, business data, real inventory, private archives or exploit details in a public issue. Include a minimal synthetic reproduction, affected version and expected behavior in the private report.

[中文操作指南](docs/zh-CN/deployment.md) · [中文恢复指南](docs/zh-CN/recovery.md)
