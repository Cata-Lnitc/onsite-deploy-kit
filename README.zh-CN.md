# Onsite Deploy Kit · 离线私有部署工具链

[English](README.md) · [下载 v2.0.0](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v2.0.0) · [安装与制包](docs/zh-CN/deployment.md) · [备份与恢复](docs/zh-CN/recovery.md)

把应用、运行环境和升级材料提前准备好，带到一台独立主机上完成检查、部署和恢复。现场运行不需要 npm 下载、Docker 或开发电脑持续在线。工具使用 Node.js 24 直接运行 TypeScript。

| 需要做什么 | 交付范围 | 从哪里开始 |
| --- | --- | --- |
| 检查一台 Windows 电脑，试用轻量项目 | 中英文报告、Node.js、SQLite、样件流转台 | [下载 Windows x64 工具包](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/download/v2.0.0/onsite-deploy-kit-v2.0.0-windows-tools.zip) |
| 交付 Java＋Vue＋MySQL 项目 | JAR、静态前端、独立 MySQL 8.4、签名升级、迁移与回切 | [使用获准的本地依赖制包](docs/zh-CN/deployment.md) |
| 在 Linux 或 macOS 上打包 | Node/SQLite 源码适配、环境检查、原生打包、服务配置模板 | [对应系统上构建](docs/zh-CN/deployment.md)，待实机验收 |
| 让 iPhone 或 iPad 访问 | 响应式网页，需甲方提供带认证的 HTTPS 入口 | [网络边界](SECURITY.md)，待真机验收 |

## 在 Windows 上试用

1. 从[发行页](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v2.0.0)取得 `windows-tools.zip` 结尾的文件及其两个校验文件，按[验签说明](docs/zh-CN/deployment.md)核对来源。GitHub 自动生成的源码 ZIP 不含运行环境。
2. 完整解压到本人可写的本机 NTFS 专用目录，运行 **Verify.cmd**。只做盘点用 **Inspect.cmd**，按样例实际要求检查用 **Node-Plan.cmd**。
3. 双击 **Node-Deploy.cmd**，核对计划，输入 `Y`。看到 `READY` 后打开同一台电脑上的[样件流转台](http://127.0.0.1:18527/)，登记一条虚构样件并更新状态。
4. 运行 **Node-Stop.cmd** 停机，再用 **Node-Backup.cmd** 备份、**Node-RestoreCheck.cmd** 核对，最后用 **Node-Start.cmd** 重新启动。SQLite 手动维护要求停机。

默认只监听本机 IPv4 回环地址，不自动注册服务、开放防火墙或接入现有数据库。同机其他用户也可能访问演示页面，请只使用虚构数据。

## 从源码运行

使用支持原生 TypeScript 和 SQLite 的可信 Node 24。Windows x64 先用本机 .NET Framework 编译器执行 `node tools/build-windows.mjs`。Linux 和 macOS 可用 `sh onsite.sh` 调用相同的命令。

```sh
node --no-addons src/cli.ts --help
node --no-addons src/cli.ts inspect --ports 18527 --min-cpu 1 --min-memory 0.5 --min-disk 1
node --no-addons src/cli.ts node-app plan
node --no-addons src/cli.ts node-app deploy
node --no-addons src/cli.ts node-app status
node --no-addons src/cli.ts node-app stop
```

## Java 项目如何升级

私有完整包提供 Field Desk 工单示例，网页端口为 `18427`，私有 MySQL 端口为 `33427`。示例应用从 1.0.0 升级到 1.1.0，工具链本身是 2.0.0。

```text
plan → deploy → backup → restore-check
plan --for upgrade → upgrade → status → rollback
points → restore-check --point ID → restore --point ID --confirm ID
```

应用回切保留新版写入的记录和兼容字段。数据恢复另建数据库及附件目录。Java 本地恢复点绑定 Windows 账号。要在另一台电脑恢复，需在原账号仍可用时提前完成[接收端定向导出](docs/zh-CN/recovery.md)。

## 验证到哪一步

Windows x64 已使用两个虚构项目验证本地部署、签名迁移、就绪失败回切、记录和附件恢复。Linux、macOS 已完成部分输入样例和服务模板检查，无人值守重启及真机情况见[验收清单](docs/zh-CN/roadmap.md)。

[技术架构](docs/zh-CN/architecture.md) · [安全与隐私](SECURITY.md) · [第三方组件](THIRD_PARTY.md) · [参与开发](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [MIT 许可](LICENSE)
