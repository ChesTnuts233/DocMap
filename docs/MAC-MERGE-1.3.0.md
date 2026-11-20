# Mac 1.3.0 增量合并与交付说明

准备日期：2026-11-20。本文件是合并准备，不是 Mac 构建完成或验收通过的回执。

## 合并范围

Windows 仓库基线为提交 021913c（从已交付 1.1.0 源码归档创建）。需要合并的功能提交：

1. b2af110：思维导图首页、持久化页面库、配套测试与文档。
2. c1e5c0e：元素点击关系、关系图、跨页预览、单文件交互导出、断链检查与测试。

随附 git bundle 包含上述提交的完整父提交和对象，可用于三方合并；其 main 分支还含独立 Skill 和示例提交，本次不需要一并引入。不要直接 checkout Windows main，也不要把 Windows 源码目录整份覆盖 Mac 工程。

## Mac 侧必须保留的能力

最近一次已知 Mac 基线是 1.1.3，执行时应重新确认实际版本和未提交改动：

- 模型列表自动获取、刷新、手填回退及跨地址密钥隔离。
- 显式异步钥匙串访问；启动不自动解密；拒绝后不自动重试；重复保存复用密文；解锁期间阻止并发配置修改。
- 局部 AI 修改一次提交直接应用。
- 完整 ad-hoc 开发签名、macOS 最低版本 13、Apple Silicon 原生构建。
- 已有 Mac 菜单、关闭窗口后的生命周期及原生 reopen 行为。

## 合并步骤

1. 检查目标 Mac 的现有任务、工程目录、版本、Git 状态以及已有交付包。保留原始工程和 release 产物；如果有未提交工作，先保存可恢复快照，不使用 reset --hard、强制覆盖或删除工作树。
2. 核对交接包 SHA-256，执行 git bundle verify。Mac 目录没有 Git 时，先在当前真实源码上建立本地基线提交；不要伪造其既有版本历史。
3. 从 Mac 当前代码创建专用合并分支，将 bundle 的 main 获取到独立来源引用。示意命令（实际路径和分支名由执行者核实）：

       git fetch /path/to/HTML-Studio-Mac-Merge-1.3.0.bundle main:refs/remotes/windows-source/main
       git switch -c feature/page-interactions-1.3
       git cherry-pick b2af110
       git cherry-pick c1e5c0e

4. 两次 cherry-pick 均依赖三方合并。main.cjs、preload.cjs、app.js、package.json、package-lock.json、README 和构建脚本如有冲突，按行为合并，不能统一采用任一侧文件。Git 不要求 Mac 历史与这些功能提交同源，但必须能读取 bundle 中的父提交对象。
5. 保留 Mac 的配置、模型和签名分支；引入 library:* IPC、首页桥接与关系图接口时保持受信调用校验。package.json 与锁文件版本一致；Mac 最低版本保持 13 或现有更严格要求。
6. Windows 侧说明和安装文件名不能作为 Mac 的交付记录。更新 Mac README、验收说明、构建产物命名及测试清单后再构建。

## 验收与产物

- 运行现有全部 Mac 单元测试和 E2E，必须保留模型发现、钥匙串和直接应用 AI 修改的专项测试；新增首页与交互专项，不能仅以 Windows 的 28 项测试代替。
- 交互专项包含 A→B→A→C、独立单文件导出、关系重启恢复及失效元素阻止导出。该测试在 Windows 使用显示的隔离预览窗口进行真实点击，避免隐藏窗口未收到输入；Mac 按实际支持能力验证，不能绕过桌面控制授权。
- 构建 arm64 DMG 和应用 ZIP；只读挂载 DMG，复制应用到隔离验收目录，再对复制安装后的应用运行打包 E2E。
- 核对 Mach-O arm64、应用版本、包内容及 codesign --verify --deep --strict；记录 Gatekeeper/spctl 实际结果。ad-hoc 不等于 Developer ID，不等于已公证。
- Dock 实际点击若不能自动观察，分别记录人工确认、Launch Services 重开和脚本结果，不能相互冒充。
- 输出安装包、应用 ZIP、源码 ZIP、Mac 验收说明及 SHA256SUMS；明确 Intel、真实模型、系统钥匙串实测与签名公证的实际范围。
- 将最终任务链接、产物路径、哈希、测试结果和未完成项回传来源 Cindy 任务，不能只报“完成”。

## 当前阻塞

2026-11-20 查询原 Mac 构建任务时，宿主返回 REMOTE_UNAVAILABLE，说明目标设备离线。此次本机只准备合并材料，尚未把它们传到 Mac，也未执行 Mac 合并、构建或实机测试。
