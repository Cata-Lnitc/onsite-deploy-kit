# Contributing

[English](README.md) · [简体中文](README.zh-CN.md) · [Security](SECURITY.md)

Use a trusted local Node 24 runtime. The CLI has no runtime npm dependencies. Build helpers only in a clean checkout. See the [build guide](docs/en/deployment.md). Use fictional data in an isolated working directory.

1. Describe the user-visible behavior, affected profiles and fallback plan. Keep site configuration and credentials outside Git.
2. Review the relevant diff. Update the command help, both guides and the explicit allowlist in `tools/release-files.mjs` when adding source.
3. Select a uniquely named test related to the changed behavior. Check the test name and count. For a schedule change, an example is shown below.
4. Record the exact OS, runtime, observed output and remaining limitations. Use a new synthetic installation for a deployment exercise. A passing fixture does not qualify a native platform.
5. Review staged files for secrets, real systems, local paths and generated state before publishing. Do not upload private builds or running directories.

```text
node --no-addons --permission --allow-fs-read=. --test --test-isolation=none --test-name-pattern="^Backup clock handles exact due time and backwards jumps$" test/operations.test.ts
```

Type checking uses `tsconfig.json` and the pinned development dependencies. Keep builds offline when working at customer sites. Do not add unattended deployment tasks or installation hooks.
