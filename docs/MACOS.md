# macOS 支持与构建交接（1.1.0）

## 当前状态

macOS 适配和构建脚本已加入源码。当前开发工作区运行在 KooPC（Windows），尚未生成或实机验证 Mac 安装包；不能把 Windows 上的测试通过当成 Mac 验证通过。Windows 1.0 验收记录见 ACCEPTANCE.md。

目标 MacBook Air 为 Apple M2，使用 arm64 原生版本，无需 Rosetta。另提供 Intel x64 构建入口；两个独立安装包，不是 Universal 合包。

2026-11-19 在 Windows 上的 1.1 回归结果：17/17 项单元及接口测试通过；NSIS 构建成功；打包应用的核心、工作流、桌面菜单三套测试均 exit=0；14 个软件文件与包内代码一致。桌面测试明确跳过 Mac Dock 生命周期检查，Mac 实机清单仍保持待执行。

## 已加入的适配

- Apple Silicon / Intel 的 DMG 与 ZIP 构建配置，架构独立下载 Electron，不使用 Windows 的 electron.exe 或错误架构运行时。
- 128 至 1024 像素 ICNS 图标、开发工具分类、拖入 Applications 的安装界面。
- 原生应用、文件、编辑、视图、窗口和帮助菜单；Command+S 保存、Command+Shift+S 另存、Command+Z 撤销、Command+Shift+Z 重做。
- 原生文字剪切、复制、粘贴与全选；输入框内撤销不回退工程；Command 或 Shift 多选元素，Mac 退格键可删除选中元素。
- 红色关闭按钮处理未保存工程后关闭窗口，应用保留在 Dock；Dock 激活创建新窗口并重置文档状态，避免覆盖旧工程。Command+Q 退出前同样提供保存、不保存和取消。
- macOS 系统加密密钥与本机数据路径沿用 Electron 的平台实现；工程与 HTML 格式不变。

## 在 Mac 上从源码启动

安装 Node.js 22.12 或更新版本（推荐 24 LTS），解压源码包，在解压后的目录运行：

    npm ci
    npm start

不要把 Windows 的 node_modules 复制到 Mac。源码包中的启动脚本可通过 zsh ./启动编辑器.command 运行；若要双击，先在 Mac 为该文件添加可执行权限。安装完成的 .app 不需要 Node.js。

## 构建和自动验收

在 Mac 的源码目录依次运行：

    npm run icons
    npm test
    npm run test:electron
    npm run test:workflows
    npm run test:desktop
    npm run build:mac
    npm run test:packaged

指定架构：

    npm run build:mac:arm64
    npm run build:mac:intel
    npm run build:mac:all

默认 build:mac 使用当前 Node.js 的 CPU 架构；M 系列 Mac 请安装原生 arm64 Node，或明确使用 build:mac:arm64。自动测试同样按当前 Node 架构选择 .app；可用 STUDIO_EXECUTABLE 环境变量明确指定程序绝对路径。

预期产物（仅命名约定，并非本机已经生成）：

    release/HTML-Studio-1.1.0-arm64.dmg
    release/HTML-Studio-1.1.0-arm64.zip
    release/mac-arm64/HTML Studio.app
    release/HTML-Studio-1.1.0-x64.dmg
    release/HTML-Studio-1.1.0-x64.zip
    release/mac/HTML Studio.app

打包测试日志为 test-results/packaged-report.txt。Mac 的桌面测试必须输出“PASS macOS 关闭窗口保留进程、Dock 激活重新打开、文档状态隔离”，而不能仅显示跳过。

## 签名与分发

当前没有配置 Apple Developer ID 证书或 Apple 公证凭据。本地构建不等同于已签名、公证并可公开分发的正式版本；Apple Silicon 所需的本地 ad-hoc 签名由打包器处理。系统可能提示未识别开发者，只对自己确认来源的开发包使用系统允许的打开方式，不要求关闭 Gatekeeper。

面向外部正式分发时，在 Mac 构建环境通过 electron-builder 支持的环境变量配置 Developer ID 签名与公证，不能把证书密码、Apple 密钥写入源码。构建脚本不覆盖显式的 CSC_IDENTITY_AUTO_DISCOVERY 配置，也不会自动上传或发布产物。

## Mac 实机验收清单（待执行）

- [ ] arm64 DMG 和 ZIP 构建成功，.app 可启动。
- [ ] 17 项单元测试及三套源码/打包端到端测试通过。
- [ ] 原生菜单保存、文字复制粘贴、工程撤销、Command 多选正常。
- [ ] 关闭窗口、Dock 重开、Command+Q 的保存/放弃/取消正常。
- [ ] 密钥在 Keychain 可用时加密保存并可在重启后恢复。
- [ ] HTML 导入、导出、交互预览和 Windows 工程交换正常。
- [ ] 拖入 Applications 后启动正常；记录安装、签名和公证的实际状态。
- [ ] Intel 包在 Intel Mac 单独完成运行测试（仅构建不能视为运行通过）。
