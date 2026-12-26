# Component inventory

The repository MIT license covers original toolkit source and fictional examples. Third-party components retain their own licenses. The source checkout includes a development lockfile, no installed dependency tree and no application runtime binaries.

## Windows public tools

| Component | Release input | Location or status |
| --- | --- | --- |
| Node.js x64 and included SQLite | Node 24.19.0 | `runtime/node.exe` and the distribution's full `runtime/NODE-LICENSE.txt` |
| Inventory, instance and service helpers | Built from this project | `src/host/*.cs` and matching `runtime/*.exe` |
| Windows, local WMI and .NET Framework 4.x | Host supplied | System prerequisites |
| TypeScript and Node type declarations | 5.9.3 and 24.19.2 | Development only, versions in [lockfile](package-lock.json) |

Each output includes `COMPONENTS.json` and `SHA256SUMS.txt`. Review the actual build and keep the upstream license text with any redistributed runtime. OS helpers compiled from this repository are covered by the archive signature. They have no individual publisher Authenticode signature.

## Private Java example inputs

These locally supplied artifacts are excluded from the public tools ZIP and Git history.

| Component | Locally exercised input | Expected notices in a private build |
| --- | --- | --- |
| Microsoft Build of OpenJDK, jlink image | 25.0.5.0.2 | `runtime/stack/java/legal/` per module |
| MySQL Community Server, client and dump utility | 8.4.13 | `runtime/stack/mysql/LICENSE` and `README` |
| MySQL Connector/J | 9.7.0 | Notices within the driver distribution |
| Vue production runtime | 3.5.45 | `runtime/stack/app/VUE-LICENSE.txt` |

Before delivering third-party binaries or a custom project, review licensing, source availability, notices, native library requirements and the precise distribution terms applicable to the build.
