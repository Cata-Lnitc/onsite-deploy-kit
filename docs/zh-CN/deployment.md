[中文首页](../../README.zh-CN.md) · [English](../en/deployment.md) · [备份与恢复](recovery.md) · [安全边界](../../SECURITY.md)

# 安装与制包 · 3.0.0

组合项目请先看[Windows 组合部署](suite.md)。下文介绍经典项目和公共包的验签流程。`Console.cmd` 会按介质选择项目，安装与恢复前请核对实例名。

## 先选介质

公开 Windows x64 工具包含 Node 24、SQLite、四个 .NET Framework 助手和虚构示例。Java 运行栈需在受信构建机独立制包。不要把使用过的程序目录、现场配置、报告、密钥或备份上传到公共仓库。

Windows 使用本机可写的 NTFS 固定盘、.NET Framework 4.x、本机 WMI 及所需的 x64 原生运行库。建议使用 `D:\Apps\Desk` 这类简短的专用路径。避开共享盘、映射盘、同步目录、链接及系统保护目录。用普通账号部署，保留账号及权限。详见[第三方清单](../../THIRD_PARTY.md)。

| 检查场景 | 处理器数 | 可用内存 | 解压后剩余磁盘 | 端口 |
| --- | ---: | ---: | ---: | --- |
| 通用环境检查 | 2 | 2 GiB | 20 GiB | 8080 |
| Node 示例 | 1 | 0.5 GiB | 1 GiB | 18527 |
| Java 示例 | 2 | 0.75 GiB | 1 GiB | 18427、33427 |

Windows 示例的初筛下限为构建号 17763。实际兼容性、并发负载、数据增长和恢复空间还要按项目复核。发现域控、关键项目无法确认或端口占用时会阻断部署。普通文件共享需现场核对用途。工具不会抢占端口、修改防火墙或自动注册服务。

## 验签与解压

取得 ZIP、`.zip.sha256` 和 `.zip.sha256.sig`。用独立可信渠道核对签名公钥。v3.0.0 使用 Ed25519，公钥 DER SPKI 的 SHA-256 指纹为 `5c8bf3ff002e299729b21baaeaf099f6e55082d02edca42041401634070fc0be`。

在已信任的源码目录使用可信 Node 运行以下命令。按实际位置调整 ZIP 路径，两个校验文件与压缩包同目录。目标机没有 Node 时，可以先在可信构建机验签，再把独立核定的摘要带到离线机，使用系统命令复核。

```powershell
$zip = '.\onsite-deploy-kit-v3.0.0-windows-tools.zip'
Get-FileHash -LiteralPath $zip -Algorithm SHA256
node --no-addons .\tools\verify-release.mjs $zip .\keys\release.pub
```

完整解压到空目录，生成任何本机文件前执行 `.\runtime\node.exe --no-addons src/cli.ts verify --strict`。该命令核对原始文件集合和 Windows 签名清单。部署后可运行 **Verify.cmd** 核对清单中的文件，允许额外存在现场配置、实例和报告。替换升级介质后会与最初清单不同，使用 `plan --for upgrade` 单独验签。

## 日常使用

- **Inspect.cmd** 在 `reports/` 生成带采样时间的中英文与 JSON 报告。检测只写报告，内容仅供内部使用。Windows 可使用 `inspect --drive D --ports 18427,33427 --out reports` 指定检查目标。Unix 可选处理器、内存、磁盘、端口和输出目录。
- **Node-Plan.cmd** 或 **Plan.cmd** 按实际项目检查。首次部署前如需自定义站点，将 `node.site.example.json` 复制为 `node.site.json`，或将 `site.example.json` 复制为 `site.json`。使用独立的小写站点名及 1024–65535 范围内互不相同的端口。`backupMinutes` 可取 15–10080，默认 1440。部署后保留原配置及原始运行包，实例会校验绑定关系。
- **Node-Deploy.cmd** 或 **Deploy.cmd** 确认 `Y` 后执行，重复运行复用一致的实例。看到 `READY` 后打开所示地址。使用同组 **Status**、**Stop**、**Start** 管理，等待 `STOPPED` 后再移动资料或退出账号。
- 在 Windows 成品目录操作时，下文命令前加 `.\runtime\node.exe --no-addons src/cli.ts`。操作 Node 示例再加 `node-app`。经授权的 `deploy --yes` 只跳过交互确认。Java 可先运行 `plan --for upgrade`，再用 `apply --for upgrade --expect HASH --yes` 绑定已核对的计划。工作进程会拒绝已变化或超时的请求。
- `diagnostics` 和 `node-app diagnostics` 输出有限字段的 JSON，分享前仍需复核。告警或备份过期返回 2。普通命令 0 表示成功，1 表示失败或候选版本已回切，2 表示取消或尚未就绪，3 表示阻断。环境检测的 2 表示待核。
- [恢复指南](recovery.md)涵盖中断处理、周期备份、签名升级及数据恢复。不要让两个程序同时使用一份实例目录。v0.2.0 需保留原程序与数据库，不能直接覆盖。

## Windows 开发者制包

从干净源码目录开始，使用本机受信的 Node 24 x64 发行文件及相邻 LICENSE、Windows tar、Framework64 C# 编译器。准备单独受保护的密钥目录，路径按实际情况替换。新发布者只执行一次 `init`。以后复用同一账号和两个环境变量，跳过初始化。仓库内的公钥只能用于验证。

```powershell
$env:ODK_KEY_FILE   = 'D:\private-build\publisher.dpapi'
$env:ODK_PUBLIC_KEY = 'D:\private-build\publisher.pub'
node tools/build-windows.mjs
node tools/signing.mjs init
node tools/package-windows.mjs --tools
```

完整包使用相同的构建环境和签名身份。示例另需带 jlink 的 JDK、含 mysqldump 的 MySQL 8.4 x64、Vue 发行包、Connector/J。中间的升级包构建命令可选，默认生成示例应用 1.1.0。

```powershell
$env:ODK_JDK_HOME   = 'D:\inputs\jdk'
$env:ODK_MYSQL_HOME = 'D:\inputs\mysql'
$env:ODK_VUE_HOME   = 'D:\inputs\vue'
$env:ODK_JDBC_JAR   = 'D:\inputs\mysql-connector-j.jar'
node tools/build-stack.mjs
node tools/build-update.mjs
node tools/package-windows.mjs
```

`dist/` 下会生成干净目录、归档、摘要及独立签名。单独保管原始介质、校验文件、站点配置和后续升级材料。更换构建输入时另起干净源码目录。完整包仅供私下验证，分发前逐项复核第三方许可及源码交付要求。

## 接入自己的 Java＋Vue＋MySQL 项目

将示例栈构建命令替换为 `node tools/build-stack.mjs D:\inputs\my-project`。准备下列四项，无需设置示例专用的 Vue 与 JDBC 环境变量。业务升级使用 `node tools/build-update.mjs D:\inputs\next-app D:\inputs\change.json`，不能把演示升级配方套用到真实项目。

| 输入 | 约定 |
| --- | --- |
| `project.json` | 参考 [Field Desk](../../examples/field-desk/project.json)。版本号三段数字。可选 `maxHeapMiB` 为 64–4096 整数，默认 128。最低可用内存需另留 384 MiB。实际容量另做测量 |
| `app.jar` | 可独立执行，包含所需 JDBC 和运行依赖。监听 `SERVER_ADDRESS` 和 `SERVER_PORT`，读取 `SPRING_DATASOURCE_URL`、`SPRING_DATASOURCE_USERNAME`、`SPRING_DATASOURCE_PASSWORD`，禁用远程配置、遥测及自动迁移 |
| `web/` | 已构建的离线 Vue 资源，含 `index.html`。由 Java 同源提供，根目录通过 `ODK_WEB_ROOT` 和 `SPRING_WEB_RESOURCES_STATIC_LOCATIONS` 传入。静态资源和 API 使用相对地址 |
| `schema.sql` | UTF-8 单库脚本，在新建的 `onsite_app` 中执行一次。不要切换数据库、读外部文件或管理用户。不导入第三方存量库 |
| 就绪约定 | `GET /` 返回带 HTML 根元素的首页，`GET healthPath` 在数据库可用时返回 HTTP 200 和 `{"status":"UP"}`。默认 `/health/ready`。Java 启动检查窗口 75 秒 |

只验证了随包 Field Desk。第三方 Spring Boot 项目需逐项验证环境变量、JDK 模块、数据库兼容性、启动时间、内存及静态资源映射。

`ODK_UPLOADS` 指向受控附件目录。`ODK_APP_VERSION` 用于就绪验证。出现 `ODK_SHUTDOWN_FILE` 对应的文件时，应用应尽快停止写入并退出，协作停机窗口为 10 秒。项目代码本身需要单独审查网络行为及文件权限。

## 接入自己的 Node 项目

参考[样件流转台](../../examples/parcel-board/app.mjs)。提供含 `id` 与三段数字 `version` 的 `project.json`、受信的 `app.mjs` 及已构建的静态资源。实现同步初始化事务 `install(db)`、同步只读探针 `check(db)` 和同源路由 `handle(req,res,db)`，其中 `GET /` 需返回成功。工具负责 `GET /health/ready`。非 GET 请求携带 `X-Onsite-App: 1`。

源码模式可把审核后的项目放入 `node-project/`，Windows 私有制包使用 `node tools/package-windows.mjs --node-project D:\inputs\my-node-app`。依赖提前打入项目，现场无需安装包或加载外部原生插件。SQLite 实例绑定项目文件摘要，更换业务版本需独立设计数据迁移。

## Linux、macOS 与系统服务

在目标系统和 CPU 架构上准备自包含 Node 24，将 `ODK_NODE_LICENSE` 指向完整许可文件。执行 `node tools/package-node.mjs`，可追加一个本地项目目录。检查动态库与归档内容。Windows 签名机用 `node tools/sign-archive.mjs ARCHIVE APPROVED_SHA256` 为已独立审核的原生归档签名，再按常规流程验签。此签名不提供 Apple 公证，请保留原生安全保护。

核验后用 `sh onsite.sh node-app plan`、`sh onsite.sh node-app deploy`、`sh onsite.sh node-app stop` 操作。首次部署完成后，服务管理器可用 `node-app serve` 前台托管。运行 `node-app service-plan` 输出平台模板，Windows Java 使用 `service-plan`。需另行核对账号、目录权限、服务登录权限、用户会话和启动依赖。命令只输出配置，注册服务需另行授权。参考 [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) 和 [Apple launchd](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)。
