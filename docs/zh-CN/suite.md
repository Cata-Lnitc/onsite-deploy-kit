[中文首页](../../README.zh-CN.md) · [English](../en/suite.md) · [验签](deployment.md#验签与解压) · [安全边界](../../SECURITY.md)

# v3.0.0 · Windows 组合部署手册

## 先决定交付范围

`windows-tools` 可直接演练 Node＋SQLite。`windows-suite` 由发布人在可信 Windows x64 开发机离线构建，可选择 Java＋MySQL、Python＋SQLite 或两者组合。示例 Workshop 包含模拟工单和标签，程序版本从 1.0.0 升到 1.1.0。工具版本为 3.0.0。不要用新包覆盖旧版本或既有数据库目录。

目标机使用低权限专用账号、固定 NTFS 盘、.NET Framework 4.x、WMI 和与运行库匹配的 x64 原生组件。检查器使用 Windows 构建号 17763 作为最低筛选线。生产环境还要核对系统维护周期和运行库支持范围。域控、关键判断缺失和端口冲突会阻止部署。普通文件共享及主机负载需要人工复核。

| 模拟组件 | 本机地址或用途 |
| --- | --- |
| Java＋Vue | `http://127.0.0.1:23491/` |
| Python＋Waitress | `http://127.0.0.1:23492/` |
| 私有 MySQL | `127.0.0.1:43491`，仅应用访问，管理通过随机共享内存通道 |
| 打印校样 | `127.0.0.1:23493`，只供应用与本机代理使用 |

示例要求两个逻辑处理器、1 GiB 当前可用内存、解压后 3 GiB 空闲空间。实际空间还需容纳业务数据、加密块、试恢复库、候选副本、历史版本和导出文件。示例的 JVM 初始堆 32 MiB、最大堆 192 MiB、MySQL 缓冲池 64 MiB、连接上限 18 和应用池 4 只适合模拟验证。

## 制包端

使用 Node.js 24、JDK 25、.NET Framework x64 编译器和干净源码。所有输入是经过批准的本地路径。按[签名流程](deployment.md)预置自己的 `ODK_KEY_FILE` 与 `ODK_PUBLIC_KEY`。发布私钥由 Windows 当前账号保护，严禁放进项目输入或客户包。制作更新时继续使用原签名身份。

| 环境变量 | Workshop 输入 |
| --- | --- |
| `ODK_JDK_HOME`、`ODK_MYSQL_HOME` | JDK 25、Windows x64 MySQL 8.4 分发根目录 |
| `ODK_VUE_HOME` | Vue 3.5 包根目录，包含 LICENSE 与预编译运行库 |
| `ODK_DEMO_LIBS`、`ODK_FLYWAY_HOME` | 下述命令生成的 `spring` 和 `flyway` 目录。实际项目仅需后者 |
| `ODK_PYTHON_HOME`、`ODK_PYTHON_PACKAGES` | Windows CPython 3.13 分发根目录和审核过的 site-packages |
| `ODK_OCR_HOME`、`ODK_OCR_PACKAGES` | 独立 CPython 3.12、RapidOCR、ONNX Runtime 及模型。关闭 `ocr` 后省略 |
| `ODK_PWSH_HOME` | 已审核的 PowerShell 7 便携目录。关闭 `pwsh` 后省略 |

```powershell
node --no-addons tools/build-windows.mjs
node --no-addons tools/prepare-workshop.mjs D:\Offline\maven-repository D:\Offline\classpaths
$env:ODK_DEMO_LIBS = 'D:\Offline\classpaths\spring'
$env:ODK_FLYWAY_HOME = 'D:\Offline\classpaths\flyway'
node --no-addons tools/build-suite.mjs workshop
node --no-addons tools/build-suite.mjs workshop --update
node --no-addons tools/package-windows.mjs --suite
```

其余环境变量请事先设置。`prepare-workshop` 按[依赖清单](../../examples/workshop/libraries.json)核对本地仓库，拒绝缺件与哈希不符。Python 组装只复制列出的 wheel 文件并核对 RECORD，不执行 pip 或 .pth。安装记录本身也要事先核准。实际分发前核对原厂许可、通知文件、系统依赖与签名。示例不会自动安装缺少的系统组件。

## 首次部署与日常操作

1. 在可信环境验证 ZIP 和签名。解压到新的专用目录，先运行 `Verify.cmd`。只在未添加站点文件和数据的干净目录使用 `verify --strict`。
2. 可在第一次部署前复制 `suite.site.example.json` 为 `suite.site.json`。仅填写站点标识、组件端口、备份分钟数和两个可选域名。禁用的端口及域名填 `null`。使用 DNS 裸域名，端口不得重复。安装后保留原站点文件与介质。
3. 双击 `Console.cmd`，执行环境检查和部署。也可使用 `Plan.cmd`、`Deploy.cmd`、`Status.cmd`、`Stop.cmd`、`Start.cmd`。终端中的临时控制台链接只供本机使用。停止实例后才能移动资料。
4. 在 Java 页面增加工单，查看 Python 标签。用控制台创建恢复点并试恢复。再升级、增加记录、回滚程序，核对新记录依旧存在。最后按时间与编号恢复至某一历史状态。
5. 在「操作与验收」下载本次操作记录。`Inspect.cmd` 的完整报告和控制台导出的精简记录用途不同。主机报告、诊断和日志不要发到公开仓库。

以下各行都在已解压的组合包目录中执行。涉及切换的 `--yes` 只用于操作员已经核定的动作。不要把下列步骤一次性粘贴执行。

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

## 接入独立项目

在源码仓库外准备如下文件。通用仓库不得含实际项目 JAR、现场地址、账号、站点证书、数据库或附件。

```text
approved-project/
  suite.json
  suite.site.example.json
  devices.json                 可选
  wheels.json                  可选
  application/
    release.json
    migrations/V1__base.sql    启用 Java 时按顺序提供全部迁移
    java/app.jar
    java/application.properties
    java/web/index.html
    python/app.py
```

以[策略样例](../../examples/workshop/suite.json)和[站点样例](../../suite.site.example.json)为起点。`components` 可取 `["java"]`、`["python"]` 或 `["java","python"]`。保留完整策略字段，按现场评估设置处理器、堆、连接数、启动和停机时限。`maxGiB` 同时计入未压缩 SQL 及受管文件。`maxFiles` 包含 SQLite 文件和附件，`maxTables` 限制 InnoDB 表数。`wheels.json` 可指定已审查的 Python 分发名称数组，包含全部传递依赖。默认列表见 [python-runtime.mjs](../../tools/python-runtime.mjs)。

```json
{"id":"workshop","version":"1.0.0","from":null,"schema":1,"readsThrough":2}
```

首装 `from` 填 `null`，更新填当前应用版本。`schema` 为从 V1 连续计数的 Flyway SQL 版本，纯 Python 填 0。`readsThrough` 表示这个应用确实能读写的最高结构版本，须经兼容性验证。更新不得改动历史脚本。SQLite 变更由签名应用负责，并须兼容前一程序。应用会在副本中启动，不能假设任何候选版本可执行外部写入。

将制包示例中的 `workshop` 换成项目根目录。更新在另一份干净构建区用相同策略、签名身份和已核定的下一版输入执行 `build-suite.mjs PROJECT --update`。将完整的 `updates/suite` 交给现场。升级前保存可信原始介质，勿改写原始运行栈。更换解释器、运行库、端口绑定或策略时，应在新目录重建并演练数据迁入。

### 进程契约

- 只监听 IPv4 回环。工具先核对 PID 与监听端口，才向 `GET /api/v1/ops/live` 和 `GET /api/v1/ops/ready` 发送认证头。两者返回 HTTP 200 和 `{"status":"UP","instance":"当前进程实例标识"}`。`POST /api/v1/ops/stop` 返回 202，停止新请求、合并 WAL 后按时以 0 退出。Python 另需 `GET /health` 返回 `{"ok":true}`。
- Java 由 `java -jar` 启动。`prefix` 默认 `ODK`，可设为项目命名空间。认证头为 `X-前缀-Ops-Token`，变量为 `前缀_OPS_TOKEN`、`前缀_OPS_INSTANCE`、`前缀_OPS_PROBE`。提供 Spring 数据源参数及 `前缀_JDBC_URL`、`前缀_DB_RUNTIME_USER`、`前缀_DB_RUNTIME_PASSWORD`。应用自身关闭自动建表和迁移，使用生产配置，禁用开发登录与初始化入口。按需读取 `ODK_WEB_ROOT`、`ODK_DATA`、`前缀_UPLOAD_TEMP` 和 `前缀_FILES_*` 各分类路径。
- Java 探针默认使用本机 HTTP。直连 TLS 时，策略 `tlsCa` 填 `suite-tls/ca.pem` 的 SHA-256。站点另备受保护的 `suite-tls/identity.p12`，证书包含 `127.0.0.1` 的 IP SAN。首次从安全凭据通道注入 `ODK_TLS_PASSPHRASE`，随后由当前账号 DPAPI 保护。不要将口令写入命令历史。
- Python 使用随包解释器及 `-I -B -X utf8`。签名入口只读，持久数据写入 `ODK_DATA`。使用 `ODK_PORT`、`ODK_OPS_TOKEN`、`ODK_OPS_INSTANCE` 和 `X-ODK-Ops-Token`。多运行时调用使用 `ODK_PYTHON`、`ODK_NODE`、`ODK_OCR_PYTHON` 和 `ODK_PWSH` 的绝对路径。禁止依赖本机开发环境。
- 应用须遵守 `ODK_ISOLATED=1`、`ODK_PHYSICAL_PRINT=0`、`ODK_NETWORK_WRITES=0`。这些是应用契约，不能隔离任意代码。将共享写入、真实打印和其他副作用交由单独受控的外部流程。不要在启动时自动消费历史任务。

## 迁入、升级、备份与恢复

- **迁入**。先部署全新实例。只接收已审查的 `suite-inbox/source.sql` 和可选的 `suite-inbox/assets/{java,python}/` 完整文件树。Java 要求 SQL 与当前 Flyway 历史完全匹配。导出仅含独立 InnoDB 表、结构和数据，排除建库、切库、DROP、锁表、触发器、视图、存储程序、跨库依赖和客户端指令。使用先建表后插入的备份方式。纯 Python 只需文件树。先停止原写入，在源应用侧合并 WAL，不要直接复制运行库。用 `suite seed-info` 输出规范摘要，与可信来源核对后执行 `suite seed --expect HASH --yes`。提供文件树时按整树替换候选副本。未提供时保留当前受管文件。源文件始终留给操作员管理。
- **升级**。维护时暂停写入，生成保护点，试恢复到随机隔离库。核对表、列、行数、校验值、序列和 Flyway 历史。只在候选库上使用临时迁移账号执行新 SQL。签名、前置版本、兼容性或就绪检查失败会阻止切换。当前版本记录是提交依据。断电后先核对介质、磁盘、日志与保护点，再用 `suite resume --yes` 重新核对已提交版本。未能确认的初始化或数据库异常需人工处理。
- **备份**。运行期间按 `backupMinutes` 自动停写、备份、校验并重启应用。范围 15 至 10080 分钟。计划不是持续可用承诺。每个 4 MiB 数据块独立认证，重复块复用。SQLite 先检查完整性和外键，非空 WAL 或回滚日志会阻断采集。`restore-check` 会认证全部数据并在独立库验证 SQL，实际恢复还会重建文件并再次检查 SQLite。
- **回滚**。`rollback` 保留当前数据和兼容结构，切回上一个应用版本。`restore` 则创建所选时间的数据副本。停止状态执行维护后仍为停机状态。旧库、未提交副本与历史点不会被自动删除。根据留存策略复核并保护唯一验证过的恢复链，禁止直接删除 MySQL 物理文件。
- **异地准备**。保留同一签名介质、站点参数和恢复点涉及的全部签名版本。目标账号先在隔离主机部署同一套件，执行 `suite receiver-init --yes`。只把 `.onsite/transfer/receiver.pub` 交给发送端，私钥留在接收方。发送端将公钥放入 `recovery/receiver.pub`，独立核对指纹后执行 `suite export-point --point ID --expect RECEIVER_SHA256`。将 `.onsite/transfer/outbox/ID.odkx3` 送到接收端 `recovery/`，通过另一可信渠道核对摘要，再用 `suite import-point --point ID --expect PACKAGE_SHA256 --yes` 导入。导入后仍需试恢复和显式恢复。请在旧账号失效前完成演练。站点绑定不同的情况应使用受控逻辑迁入。
- **范围**。打印回执库、网关、DNS 区域文件、证书、密钥、浏览器草稿和非受管文件需另行保护。恢复业务数据不会倒退同一实例的打印账本。在新机启用实物输出前必须先核对原设备回执和未决任务。

## 站点交接

`suite service-plan` 只输出 Windows 服务安装建议。服务账号必须与部署账号一致，具备服务登录权限并可使用对应的 DPAPI 凭据。应用失效会触发有限次重启，连续故障需要人工核查。整组退出后的 SCM 恢复策略由管理员配置。验收包括无人登录启动、账号密码轮换、停机与重启。

`suite network-plan --bind 192.168.20.40 --port 443` 输出 Caddyfile。`--format dns` 输出 A 记录，`--format hosts` 输出 hosts 片段，`--format rollback --previous 192.168.20.41` 输出原地址记录。默认仅本机 9443。站点准备 `gateway.pem`、`gateway.key`，使用 HTTPS 上游时另备 `upstream-ca.pem`。核查权威 DNS、旧记录、区域文件、TTL、证书、浏览器同源数据与回退步骤后再安排切换。工具不会改写 DNS、安装证书、开启防火墙或启动代理。

打印样例在 Python 页选择「提交校样」，再运行 `suite agent list --device proof-01`。用实际任务号执行 `suite agent once --device proof-01 --job sample-1`。默认只生成回执，不调用驱动。重复 ID 不会二次领取。中断后状态为 `uncertain`，人工核查后用 `suite agent resolve --device ID --job JOB --decision verified` 或 `void`。实物模式需要单独签入 `devices.json`、交互桌面、批准的本机打印队列及与任务号一致的 `--confirm-paper`。内置适配器只支持单张短文本标签和毫米尺寸及偏移。`submitted` 只表示已提交到驱动。跨主机代理、多机协同、条码排版和物理校准均需专项验证。

[设备配置与回执实现](../../src/suite/printing.ts) · [示例应用](../../examples/workshop/python/app.py) · [限制与验收](roadmap.md)
