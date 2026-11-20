# 在 HTML Studio 中设计下一版 Editor

适用于 Windows 1.4.0。设计工程可以继续用节点图管理。这里建立的是“真实模板 → 可编辑设计 → agent 接入源码 → 新版本”的工作流。

## 用户操作

1. 在首页点 **设计 Editor 界面**，选择 **编辑工作台 / 节点图首页 / 模型设置**。每次创建一份独立设计工程并加入首页；要继续上次设计，直接点已有节点。
2. 点选或多选画布里的界面元素，在属性面板、AI 助手或 HTML/CSS 面板中改文字、布局和样式。模型设置沿用当前 Editor 的配置；设计稿中的模型表单是静态示意，不会读取当前密钥。
3. 蓝色虚线区域是动态插槽，例如画布、图层列表、页面节点图、选择列表。可以改插槽的外观和尺寸，但它们的内容由运行时填充，不允许删除、复制、改 ID 或加入静态子内容。
4. 点击 **检查插槽**。遗漏行为节点、修改绑定标记、插入脚本等会被拒绝。属性、删除、代码与 AI 修改不符合契约时回滚；也可以自己撤销、重做。
5. **保存工程** 用于下次继续；**预览 / 导出 HTML** 用于查看静态设计；**导出给 agent** 生成一个 .studio-ui.json 接入包。三种产物用途不同，请不要把普通 HTML 当成安装包。
6. 将设计包与对应源码交给 agent，说明希望增加的功能和目标版本。可以同时提供首页中绘制的页面关系及其交互 HTML，作为跳转需求说明；这些示意连线不会自动改写 Editor 的控制器。

例如：用 1.4 设计 1.5 的工作台，把标题、侧栏和 AI 面板重新排布；agent 接入设计模板，补齐新按钮的行为，测试后生成真正的 1.5 安装包。用户所说的“1.0 设计 1.1”也是同一个流程。

## 当前边界

- 这次开放三个主要界面。弹窗共用模板已经分离，但尚未逐个做成设计入口。
- 预览中按钮用于展示外观，动态插槽不会执行真实文件操作或嵌套第二个 GrapesJS。
- 初始状态隐藏的属性面板、审阅区等仍保留在模板中，可以从图层和 HTML/CSS 定位；暂未提供全部运行状态的可视化切换器。
- 固定行为节点保留 ID、标签和绑定标记。要删除或更换既有行为、增加新功能，应让 agent 同步修改契约与逻辑并补充测试；不能只靠拖动设计稿完成。
- 源码未被自动覆盖；正在使用的软件不会随设计稿即时改版。正式发布仍需构建、测试与版本管理。
- 当前原生单元测试和 Windows 打包验证不代表 Mac 已验收。Mac 合并应保留其独立的模型列表、钥匙串、签名及系统版本修复。

## 模板与逻辑如何分开

| 位置 | 用途 |
| --- | --- |
| renderer/views/workspace.html | 编辑工作台静态结构 |
| renderer/views/home.html | 节点图与交互关系首页结构 |
| renderer/views/settings.html | 模型设置表单结构 |
| renderer/views/dialogs.html | 共用弹窗与节点浮动工具 |
| renderer/views/*.css | 各界面的样式覆盖入口 |
| renderer/views/contracts.json | 固定行为节点、选择器、事件标记、动态插槽契约 |
| renderer/ui.js | 挂载模板并绑定共用关闭操作 |
| renderer/app.js、home.js、relations.js | 编辑、页面库与关系图的行为控制器 |
| renderer/design-contract.js | 浏览器和 Node 共用的候选模板校验 |
| electron/ui-design.cjs | 白名单模板读取、来源指纹与设计包组装 |
| scripts/build-views.cjs | 检查模板并生成 view-templates.js |
| scripts/apply-ui-design.cjs | 在源码中检查或接入设计包 |

原有 style.css / home.css / relations.css 仍是基础样式。设计画布单独加载基础样式，工程只保存可编辑覆盖规则。插槽说明样式只出现在画布和预览中，不写入正式候选 CSS。原有动态节点仍由控制器按工程状态生成。

## 交给 agent 的步骤

先在源码副本或分支中运行：

    npm ci
    node scripts/apply-ui-design.cjs "新版工作台.studio-ui.json" --check

默认和 --check 均只读；--apply 才会修改指定模板和样式，并保留 .bak：

    node scripts/apply-ui-design.cjs "新版工作台.studio-ui.json" --apply
    git diff -- renderer/views
    npm test
    npm run test:design
    npm start

接入包包含 html、css、previewHtml、来源版本、文件 SHA-256、固定文件映射及操作说明。previewHtml 可另存为一个 HTML 文件直接浏览。接入工具只承认三个界面的白名单路径；不允许写主进程、preload 或任意文件。

模板、样式、基础 CSS 或契约的指纹变化时，直接接入会被阻止。agent 应审阅差异并在分支手工合并，重新验证，不应伪造指纹跳过冲突。多个界面设计包应逐个检查与接入。

契约检查仅保证既有绑定结构的基本条件，不能证明任意 CSS 修改后所有按钮都可见、可点击。agent 必须检查响应式、布局遮挡、键盘操作、预览、保存与撤销，并实现用户新提出的真实功能。不要重写固定契约来掩盖漏掉的节点。

完成后提升版本，Windows 执行：

    npm run build:win
    npm run test:packaged

Mac 需要在 Mac 分支合并后本机构建并验收。本轮 Windows 源码不能整包替换 Mac 的独立修复。

建议给 agent 的任务：

> 请在保留现有功能和平台修复的前提下，读取这个 .studio-ui.json，核对源码指纹与文件映射，把设计接入下一版 Editor。先检查再应用模板；根据我补充的需求实现新交互。运行单元、设计闭环与打包回归测试，最后交付安装包、变更说明和尚未验证事项。
