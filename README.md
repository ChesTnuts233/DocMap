# Kanban & HTML Studio 1.5.1

dev 源码已正式将独立思维导图/节点图工具命名为 **Kanban**，并提供 **Kanban / HUB / HTML Editor 双工具入口**与**独立 Kanban 安装包**：Kanban 与编辑器分别运行在独立 Electron 进程，打开页面、生成 HTML 快照、回写节点信息均经真实 HUB 调度；Kanban 也可作为独立桌面应用直接启动（`npm run start:kanban`）或打包安装（`npm run build:kanban:mac` / `npm run build:kanban:win`）。`npm start` 使用 HUB 双工具入口，`npm run start:legacy` 保留旧集成版。详见 [KANBAN.md](docs/KANBAN.md) 与 [HUB 拆分架构](docs/HUB-SPLIT.md)。

dev 源码新增 [Cindy 右侧实时页面预览](docs/CINDY-LIVE-PREVIEW.md)：在 Editor 的“文件 → Cindy 实时预览”获取本机地址，在 Cindy 右侧浏览器查看；修改自动同步，暂停后可用 Cindy 原生评论和截图。此改动尚未包含在原 1.5.1 安装包中。

页面编辑画布与节点图现在都支持点击选中和拖动框选。节点单击不再进入编辑器，双击或右侧“打开编辑”进入；节点图空白拖动框选，空格＋拖动或中键平移。Ctrl / Command / Shift 可追加选择。页面框选选中完整包围的元素，并支持批量属性与 AI 修改。安装包：release/HTML-Studio-Setup-1.5.1-x64.exe，详细边界与验证见 [选择交互验收](docs/ACCEPTANCE-1.5.1.md)。

新增真正的 ZIP 工程文件 **.editorhtml**：包含多页面可编辑数据、HTML 快照、节点层级和交互关系。打开随交付提供的 **HTML-Editor-Frontend-1.5.1.editorhtml**，即可把 Editor 自身的 12 个界面节点整体放入首页编辑；改好后保存工程包交给 agent。首页同时支持“打开 .editorhtml 工程 / 保存工程包 / 打包全部页面 / 导出 Editor 前端工程”。格式、保存范围与接入方法见 [EDITORHTML.md](docs/EDITORHTML.md)。

1.5 Windows 安装包位于 release/HTML-Studio-Setup-1.5.0-x64.exe；旧版说明与安装包保留。

首页新增 **设计 Editor 界面**，可把真实的工作台、节点图首页、模型设置作为设计节点打开。支持点选、多选、AI 与手工修改，保留动态画布插槽；保存后继续编辑，或导出 .studio-ui.json 交给 agent 接入真正的新版本。完整操作、模板映射与接入命令见 [Editor 界面设计工作流](docs/EDITOR-UI-DESIGN.md)。

1.4 安装包：release/HTML-Studio-Setup-1.4.0-x64.exe；验收说明见 docs/ACCEPTANCE-1.4.0.md。下面保留 1.3 的交互图与通用使用说明。1.3 架构 HTML 是该版本的历史快照，其中“自编辑尚未实现”的描述已由本次三个界面设计入口推进，仍不支持自动改写正在运行的安装包。

[技术架构与自编辑工作台方案（单文件 HTML）](docs/HTML-Studio-Architecture-1.3.0.html)：可以直接导入 Editor 阅读和编辑。区分当前实现与未来的自身界面设计、源码回写方案；本文件不会自动修改编辑器前端。文档兼容性检查：node tests/architecture.e2e.cjs（默认使用本机 Windows 打包应用，其他平台通过 STUDIO_EXECUTABLE 指定实际程序）。

新增“元素点击 → 目标页面”的连接：在编辑器选中按钮点击“连接页面”，或在首页选择已保存页面中的元素。首页切换“交互关系图”查看出口，点击连线修改。支持多出口、返回、循环，预览关联页面并导出为一个可独立打开的 HTML。完整操作和行为边界见 docs/INTERACTIONS.md。

启动后以思维导图管理所有页面：新建、导入 HTML、搜索、调整父子层级，单击节点选中、双击进入编辑器。修改后可保存并返回首页，页面和层级在重启后保留。使用和数据位置见 docs/HOMEPAGE.md。

本次 1.3 安装包属于 Windows 分支；Mac 最新 1.1.3 的模型列表、钥匙串修复等需保留后再合并首页与交互图改动，当前尚未完成 Mac 合并/构建。不要用本源码包直接覆盖 Mac 最新工程。

本地、单用户的 AI HTML 编辑器，基于 Electron + GrapesJS 开源核心。1.1 增加 macOS（Apple Silicon / Intel）适配与构建入口；Mac 安装包和实机验证需在 macOS 完成，详见 docs/MACOS.md。生成的页面只有 HTML、CSS、原生 JavaScript，不包含业务后端或编辑器运行时。

## 安装和启动

### Windows 旧集成版源码 Debug

在源码目录运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./Start-EditorDebug.ps1
```

脚本默认打开独立 DevTools，启动前重建界面模板；使用 .debug/userdata 保存独立的调试页面库和模型设置，可与安装版同时运行。需要原有设计时，在 Debug 首页导入 .editorhtml 工程。日志写到 .debug/logs，关闭窗口后保留数据。仅本次进程使用 Bypass，不修改系统执行策略。

- 首次缺少依赖：加 -InstallDependencies，运行 npm ci（需要网络）。
- 只检查环境与模板：加 -CheckOnly，不启动应用。
- 不自动打开 DevTools：加 -NoDevTools。
- 等到退出并检查退出码：加 -Wait。
- 指定独立数据目录：加 -DataDirectory "D:/HTML Studio Debug"；相对路径以源码目录为基准。

修改源码后关闭 Debug 窗口、重新运行脚本；没有自动热更新。支持 Windows PowerShell 5.1 和 PowerShell 7，要求 Node.js 22.12 或以上。脚本需保留在完整源码根目录，不能单独移走运行；不会生成新安装包。

Windows 1.3 交付文件位于 release（旧版安装包保留）：

- HTML-Studio-Setup-1.3.0-x64.exe：Windows x64 安装程序，可选择安装目录，安装后从开始菜单或桌面启动。
- win-unpacked/HTML Studio.exe：免安装测试程序，需保留整个 win-unpacked 文件夹。
- HTML-Studio-Source-1.3.0.zip：源码、锁定依赖清单、测试、软件设计和使用文档；不含 node_modules，需要先安装依赖。
- SHA256SUMS-1.3.0.txt：安装包和源码包的 SHA-256 校验值。

安装后的软件无需 Node.js。安装包未配置代码签名证书，Windows 可能显示未知发布者；发布给更多用户前可补充签名。卸载保留个人配置与恢复数据，不会删除用户自行保存的工程。

从源码运行需要 Node.js 22.12+（推荐 24 LTS）：

    npm ci
    npm start

本工作区依赖与双工具 HUB 路径已经配置，也可双击“启动编辑器.cmd”。其他机器先按 [HUB 启动配置](docs/HUB-SPLIT.md) 配置 CLI，或运行 `npm run start:legacy` 使用旧集成版。首次安装依赖需要网络；默认演示模式和内置模板可离线运行。

1.1 的构建按版本生成新的文件。Mac 源码运行方式同样是 npm ci、npm start，不要复制 Windows 的 node_modules。Apple Silicon 使用 npm run build:mac:arm64，Intel 使用 npm run build:mac:intel；npm run build:mac 默认构建当前 Mac 的原生架构。安装时将 DMG 中的 HTML Studio 拖入 Applications。

跨平台源码交付为 release/HTML-Studio-Source-1.1.0.zip。Mac 构建步骤与尚待完成的实机验收见 docs/MACOS.md；源码适配完成不等同于已经生成 Mac 安装包。

## 快速体验

从首页点击“体验示例”进入下面的编辑流程；新建真实页面可直接用“新建页面”或“导入 HTML”。旧工程打开后会自动加入首页。

1. 在画布中点击元素，或者在左侧图层中选择。
2. 按住 Ctrl / Command / Shift 多选。双击元素，或点击元素旁的“AI 修改”，打开就地对话框。
3. 默认演示模式使用固定规则，不调用 AI。输入“圆角 24px，内边距 32px，添加阴影”。
4. 查看修改摘要和具体字段，再点击“应用修改”。不满意可放弃方案，应用后可撤销。
5. 打开“属性编辑”手工调整文字、颜色、布局和间距；多选时只应用你改过的样式字段。
6. 点击“预览”验证页面按钮和脚本；点击“导出 HTML”得到浏览器可运行的成品。

演示还支持字号、六位十六进制背景色、文字改为“新标题”。整页演示使用固定模板；自由生成和保留现有页面的整页改造需要连接真实模型。

## 编辑功能

- 图层搜索、点选、多选、选择父级、元素旁对话框。
- 段落、标题、按钮、容器、卡片、双列布局和本地图片插入。
- 复制、删除、上移、下移；图层拖放调整顺序，按 Shift 拖放移入容器。
- 文本、链接、图片、描述，以及文字颜色、背景、字号、字重、行高、圆角、内外边距、尺寸、Flex 布局和对齐。
- 清空样式字段可移除元素自身的覆盖，让基础样式重新生效。多选混合值为空，只改动实际编辑过的字段。
- HTML / CSS / JavaScript 编辑面板；脚本应用前做语法校验，不在编辑器内执行。
- 桌面、平板、手机视图，以及独立交互预览。

选中容器时，新组件插入其中；选择文字等非容器元素时，插入其外层容器。修改“文字内容”会替换该元素全部子内容，字段旁已有提示。复制组件时由 GrapesJS 生成新 ID，复杂脚本中的固定 ID 引用可能需要在代码面板调整。

## 自定义 AI 模型

点击“模型设置”，关闭演示模式，填写地址、模型名和 API Key。支持提供 OpenAI 兼容 Chat Completions 接口的云服务、Ollama、vLLM 等。

| 类型 | 地址示例 |
| --- | --- |
| Base URL | https://your-provider.example/v1 |
| 完整接口 | https://your-provider.example/v1/chat/completions |
| Ollama | http://127.0.0.1:11434/v1 |
| vLLM | http://127.0.0.1:8000/v1 |

“保存配置并测试连接”会发送一次小请求，验证接口响应及结构化修改能力；这可能产生少量模型费用。无需认证的本地服务可留空密钥。超时可配置为 10–300 秒。输出 tokens 为 0 时使用服务端默认限制，不发送 max_tokens；若模型兼容该参数，可设置为 256–64000。

密钥默认仅保留在主进程内存；勾选“使用系统加密记住 API Key”后，通过系统加密保存。系统加密不可用时不降级为明文。密钥不进入工程、导出 HTML 或渲染进程回读结果。

接口使用 POST、model、messages、stream: false，以及可选的 Bearer 认证。输出读取 choices[0].message.content，要求模型遵循 JSON 指令。当前未支持原生 Anthropic Messages、Responses、Azure 专用认证、自定义认证头或流式输出，可通过兼容网关接入。请填写最终接口地址，不跟随重定向。

### 三种修改范围

- 修改所选：发送选中元素的 HTML 与样式，返回限定目标 ID 的补丁。最多 40 个顶层目标；父子同时选中时，以父级为范围。
- 修改整页：发送当前 HTML/CSS/JS，根据要求保留并改造页面，可以改交互脚本。
- 生成新页：从提示词生成新页面，应用后替换当前页面。

所有结果先审阅后应用。模型请求可取消；等待或审阅期间页面发生变化时，旧方案失效。局部模式仅允许修改文本、样式、属性和内部 HTML，不修改整页脚本。AI 修改记录随工程保存，最多保留最近 30 条。

## 工程、恢复与历史

“文件”菜单支持空白页面、品牌模板、个人作品集、HTML 导入、另存为和最近工程。左侧可修改工程名称。

- 工程：保存为 .studio.json，包含页面结构、样式、脚本和 AI 操作记录，可继续编辑；兼容早期 v1 工程。
- 普通保存：写回当前文件。另存为：选择新文件位置。
- 原子保存：先写临时文件再替换；已有工程保留同目录 .bak 备份。打开对话框支持选择备份文件。
- 外部修改保护：磁盘工程已被其他程序修改时，普通保存会停止，请另存为。
- 自动草稿：编辑后约 0.7 秒保存到本机应用数据目录。异常退出后，下一次启动可恢复或放弃。
- 未保存处理：关闭、新建、打开或导入时，可选择保存、不保存或取消。主动选择不保存会放弃对应未保存修改。
- 撤销/重做：最多 50 个内存快照；一次 AI 批量修改为一步。历史不跨重启，自动草稿恢复最近的页面状态。

普通 Windows 安装的设置和恢复数据位于 %APPDATA%/canvas-html-studio。工程与导出的 HTML 保存在用户自行选择的位置。

Mac 的配置与草稿位于 ~/Library/Application Support/canvas-html-studio。Mac 关闭红色窗口按钮后应用保留在 Dock，点击 Dock 图标可重新打开；Command+Q 退出应用，同样会处理未保存修改。两台电脑可交换 .studio.json 工程，但各自的系统加密密钥不能直接复制使用，需要分别配置。

## HTML 导入与导出

支持 UTF-8 编码的常规静态 HTML 或 HTML 片段、内联样式、同目录及子目录的 CSS、图片、字体和经典 JavaScript。支持的资源内嵌到工程与导出成品，文件移动后仍可使用。导入不会运行脚本。

导入报告会列出未支持内容：CSS @import、网络脚本、模块脚本、目录之外的文件、嵌入式页面与内联事件属性。网络图片可保留，但仍需要网络。工程无法自动转换 React/Vue 构建项目，复杂网页导入后应在预览中检查布局与交互。

导入 HTML 最大 15 MB，单项资源最大 8 MB，累计资源预算 25 MB，工程最大 30 MB。模型请求上下文最大约 350 KB；大体积内嵌图片可能使整页 AI 请求超限，可缩小到具体文字或布局元素。

导出为单个 HTML，包含 CSS 与页面脚本，不包含模型密钥、GrapesJS 或 Electron 依赖。独立预览为隔离窗口，不暴露 Node.js 和编辑器文件权限；预览中禁止外部导航、表单提交与网络 API 请求。

## 快捷键

| 快捷键 | 操作 |
| --- | --- |
| Ctrl / Command + S | 保存工程 |
| Ctrl / Command + Shift + S | 工程另存为 |
| Ctrl / Command + Z | 撤销 |
| Ctrl / Command + Shift + Z | 重做 |
| Ctrl / Command + D | 复制所选 |
| Delete | 删除所选 |
| Escape | 清空选择 / 关闭当前对话框 |
| Ctrl / Command + Enter | 请求 AI 修改 |

输入框内保留文字输入的原生撤销与删除行为。

## 构建和验证

    npm test
    npm run test:electron
    npm run test:workflows
    npm run test:desktop
    npm run test:homepage
    npm run build:win
    npm run test:packaged

构建生成 Windows x64 NSIS 安装包与解包程序，不发布到任何外部服务。打包测试直接启动 release/win-unpacked 中的程序，运行核心与扩展验收流程。测试使用临时工程、本地模拟模型服务和虚构密钥，不调用真实付费模型。

在 Mac 上将 build:win 替换为 build:mac，产物为 DMG、ZIP 与 .app。test:packaged 会根据当前系统和 CPU 查找打包程序，追加 macOS 菜单、关闭窗口、Dock 重开及退出保护测试；Windows 上会明确跳过仅限 Mac 的生命周期检查。不同架构包应分别在对应机器上验证。

软件设计及边界见 docs/DESIGN.md，验收记录见 docs/ACCEPTANCE.md。test-results/ 保存截图、示例 HTML 和打包测试日志。

## 代码分层

    electron/main.cjs       桌面窗口、工程工作流、模型配置、受限 IPC
    electron/storage.cjs    工程校验、原子写入、备份、最近工程
    electron/html.cjs       HTML 导入、资源内嵌、导出清理
    electron/ai.cjs         模型请求、提示词、演示规则
    electron/protocol.cjs   结构化输出及目标范围校验
    electron/preload.cjs    编辑器可调用的窄接口
    renderer/app.js         编辑状态、选择、属性、事务、审阅和恢复
    renderer/ui.js          功能面板与对话框
    renderer/templates.js   内置页面模板
    scripts/               图标生成、打包与打包应用测试

GrapesJS 核心采用 BSD-3-Clause，Electron 采用 MIT。没有使用 GrapesJS Studio SDK 或其商业 AI 功能。本版本不包含团队协作、云托管、业务后端、多页面工程、自动更新或任意网站完整还原。
