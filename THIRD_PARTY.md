# Component inventory

The repository MIT license covers original toolkit source and fictional examples. Third-party components retain their own licenses. The source checkout includes a development lockfile, no installed dependency tree and no application runtime binaries.

## Windows public tools

| Component | Release input | Location or status |
| --- | --- | --- |
| Node.js x64 and included SQLite | Node 24.19.0 | `runtime/node.exe` and the distribution's full `runtime/NODE-LICENSE.txt` |
| Inventory, instance, service and interactive print helpers | Built from this project | `src/host/*.cs` and matching `runtime/*.exe` |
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

## Additional private suite inputs

The Workshop classpath catalog records names, Maven-relative paths and SHA-256 values for the 42 distinct offline JARs used to exercise Java 25, Spring Boot 4.1.2, MyBatis 3.5.19, HikariCP 7.0.2, Flyway 12.4.0 and Connector/J 9.7.0. The example also uses Vue 3.5.45 and MySQL 8.4.13. The [catalog](examples/workshop/libraries.json) contains metadata only.

Local Python exercises used CPython 3.13.15, Flask 3.1.3, Waitress 3.0.2 and an isolated CPython 3.12 distribution with RapidOCR 1.4.4 and ONNX Runtime 1.31.1. PowerShell 7.6.9 supplied the optional helper. Caddy 2.11.9 was used separately to check the generated loopback TLS configuration. These private dependencies, OCR weights, proxy binaries and local credentials are excluded from the public ZIP.

Review every dependency license, redistribution condition, notice, model provenance and platform requirement independently. Retain vendor notices and applicable source offers in the private delivery. The publisher is responsible for approving these inputs. A matching file digest alone does not establish permission to redistribute.
