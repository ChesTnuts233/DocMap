# 配置、语义图谱与更新契约

配置路径中的 sources[].path 和 output 相对配置文件所在目录解析。每个来源可以是目录或单个文件；别名在项目生命周期内保持稳定。输出必须是独立目录，不能等于素材目录或包含素材目录。示例：

    {
      "version": 1,
      "title": "订单系统页面图谱",
      "sources": [{ "id": "app", "path": "./materials" }],
      "output": "./html-atlas",
      "exclude": ["coverage", "tmp"],
      "maxBytes": 1048576
    }

exclude 是任意层级的完整文件/目录名，不是 glob。默认跳过隐藏项、node_modules、vendor、dist、build、coverage、release、符号链接和疑似密钥文件，仅扫描常见文本源码/文档。maxBytes 限制每个文件，超限会报告 skipped；来源为空或缺失会报错。单文件来源的键为“别名/文件名”；目录来源的键为“别名/相对路径”。

scan 返回 sourceDigest、files（按路径排序的 SHA256/字节数）、skipped。后者是扫描边界，不代表已理解文件内容。配置和 graph 请放在被扫描目录外，或通过 exclude 排除自身，否则它们的修改会形成循环。

语义图谱示例（sourceDigest 用真实 scan 输出替换）：

    {
      "version": 1,
      "title": "订单系统页面图谱",
      "sourceDigest": "完整扫描指纹",
      "topics": [
        {
          "id": "overview", "title": "订单系统", "parent": null,
          "summary": "创建与查询订单的结构说明。",
          "sources": [{ "path": "app/" }],
          "sections": [{ "heading": "范围", "text": "本次仅分析 orders.js 中的静态控制流。" }]
        },
        {
          "id": "create-order", "title": "创建订单", "parent": "overview",
          "summary": "检查输入后生成订单，非法输入直接返回错误。",
          "sources": [{ "path": "app/orders.js", "symbol": "createOrder", "lines": [1, 16] }],
          "dependsOn": [], "related": [],
          "sections": [{ "heading": "依据与边界", "text": "来源为函数实现，尚未运行服务验证。" }],
          "flow": {
            "nodes": [
              { "id": "input", "label": "接收参数", "type": "start" },
              { "id": "valid", "label": "参数合法？", "type": "decision" },
              { "id": "save", "label": "创建订单", "type": "process" },
              { "id": "error", "label": "返回输入错误", "type": "end" }
            ],
            "edges": [
              { "from": "input", "to": "valid", "label": "收到请求" },
              { "from": "valid", "to": "save", "label": "是" },
              { "from": "valid", "to": "error", "label": "否" }
            ]
          }
        }
      ]
    }

## 字段约束

- id：1–64 个小写字母、数字或连字符，必须以字母开头；不可随标题变化而改名。所有主题 id 唯一，parent 存在且无环，可以有多个根节点；主题不能使用 index 或 Windows 保留文件名 con、prn、aux、nul、com1–9、lpt1–9。
- title、summary、sections[].heading/text 是普通文字，不接受原始 HTML。生成器统一转义；不执行素材脚本。
- sources 必填且非空。path 必须来自 scan.files，或以 / 结尾的存在目录前缀；symbol 可选，lines 是实际文件中有效的起止行号，目录引用不能写行号。图谱不包含绝对机器路径。
- dependsOn：当前主题的解释依赖哪些主题；素材变化会沿此关系传递，允许循环但会去重。related 只是导航链接，不触发语义更新。两个字段的 id 必须存在，不允许自己引用自己。
- flow 可省略。nodes 有 start/process/decision/end 四种类型；edges 的 from/to 必须存在，label 必须有意义；decision 至少两个明确标签的出口。允许回环、汇合、多出口，禁止重复边。end 不应有出口；未声明终止的无出口节点显示“未提供后续”，不能自动补“成功结束”。同一主题建议不超过 12 个流程节点。
- sourceDigest 必须与构建时再次扫描相同；用于防止读完素材后又发生变动。它不是语义理解的证明。

## 输出与人工改动

- index.html：离线思维导图导航，每个节点均可打开真实页面。
- pages/<id>.html：独立静态页面、分段流程图与来源证据；返回导航无需服务端。
- docs/<id>.md、docs/index.md：对应 Markdown，流程同时保留 Mermaid 与边列表。
- atlas-map.json：可供其他工具读取的语义图谱，不自动接入 Electron 编辑器。
- assets/atlas.css、assets/atlas.js：本地样式和导航脚本，无网络请求。
- .atlas-state.json：最近成功构建的来源指纹、图谱和托管文件哈希。应与产物一起保留；缺失时不能冒然覆盖现有文件。

不要直接改输出作为长期编辑入口；应改 atlas.graph.json 的内容或 Skill 模板，再构建。生成文件与记录哈希不符时 build 在写入任何文件前失败。源图谱和素材仍可读取。build 不删除孤儿文件，输出 orphaned 列表供决定归档。只读 check 校验受管理文件哈希和内部链接，不证明描述语义正确。
