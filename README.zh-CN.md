# Onsite Deploy Kit · 离线私有部署工具链

[English](README.md) · [下载 v3.0.0](https://github.com/Cata-Lnitc/onsite-deploy-kit/releases/tag/v3.0.0) · [组合部署手册](docs/zh-CN/suite.md) · [验签与制包](docs/zh-CN/deployment.md) · [更新记录](CHANGELOG.md)

在可信构建机准备离线包，把应用、运行库、签名和恢复流程一起交给现场。目标机可以在本机检查资源、启动服务、创建恢复点，并在更新失败时回到已提交的版本。现场无需下载 npm、Maven 或 Python 包。

| 你的目标 | 使用方式 | 交付内容 |
| --- | --- | --- |
| 先试用部署和恢复 | 下载公开的 `windows-tools.zip` 与两个验签文件 | Windows x64、图形控制台、检测器、Node.js 24、SQLite、虚构样件流转台 |
| 将 Java 与 Python 一起或分别交付 | 按[组合部署手册](docs/zh-CN/suite.md)在本地构建 `windows-suite` | 导入已有数据、Flyway、SQLite、分块备份、签名升级、协调回滚与打印校样 |
| 继续使用经典 Java 或独立 Node 项目 | [经典项目手册](docs/zh-CN/deployment.md) | 保留原有命令和项目契约，旧实例使用对应版本的程序与恢复包 |

## 首次试用

1. 按[验签说明](docs/zh-CN/deployment.md#验签与解压)用独立可信的公钥和工具核验发行包，再解压到专用的本机 NTFS 目录。请勿覆盖旧实例。
2. 双击 `Verify.cmd` 核验文件，再打开 `Console.cmd`。控制台只监听本机回环地址。保持终端打开，不要分享临时链接。
3. 在「部署概览」运行「环境检查」，确认计划端口与主机角色。点「一键部署」，完成后打开模拟应用。默认地址为 `http://127.0.0.1:18527/`。
4. 在样件流转台中创建一条模拟记录，停止应用，在「备份与恢复」创建恢复点并试恢复。Node 实例手动维护前需停机。恢复后重新启动并核对记录。
5. 在「操作与验收」下载本次记录。关闭控制台会保留应用运行状态。如需释放端口，请先停止应用。

`Inspect.cmd` 会另行生成中文、英文和 JSON 主机报告。完整报告只供内部使用。控制台导出的验收记录只含经过筛选的状态与操作结果。

## 组合项目的交付边界

- 默认只绑定 `127.0.0.1`。使用独立低权限 Windows 账号，保护程序目录和 NTFS 数据目录。域控或必要条件无法确认时，部署会被阻止。
- 初次部署时创建私有数据目录。升级先暂停写入，试恢复保护点，再在新副本上执行迁移。各组件通过认证的就绪检查后才切换。切换有维护窗口。
- **回滚程序**保留最新数据，需要上一版兼容当前数据库。**恢复数据**会回到指定时间的副本。请先核对要恢复的时间和编号。
- 定时备份由运行中的托管进程负责。多份 SQLite 需先合并 WAL。跨账号恢复须在原账号可用时完成接收方登记、定向导出和试恢复。
- 安装服务、修改 DNS、启用 HTTPS 入口或接通打印机需要单独的现场审批和验收。默认打印设备只生成校样回执。

## 从源码开始

```powershell
node --no-addons src/cli.ts --help
node --no-addons tools/build-windows.mjs
node --no-addons src/cli.ts console
```

源码开发需要 Node.js 24、Windows x64 及 .NET Framework 编译器。Linux 与 macOS 保留检测和 Node 项目的源码路径。iOS 是浏览器访问端。物理断网、跨机器恢复、服务重启、真实设备和业务负载均需另验。

[架构](docs/zh-CN/architecture.md) · [经典恢复手册](docs/zh-CN/recovery.md) · [验收范围](docs/zh-CN/roadmap.md) · [安全说明](SECURITY.md) · [第三方组件](THIRD_PARTY.md) · [贡献](CONTRIBUTING.md) · [MIT](LICENSE)
