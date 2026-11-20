# HTML Studio 1.2.0 Windows 验收记录

整理日期：2026-11-19。交付内容是 HTML Editor 本体的思维导图首页。每个页面节点对应一个独立工程，点击名称进入现有可视化与 AI 编辑器。

## 已交付功能

- 新建页面、导入 HTML、打开已有工程后自动登记到首页。
- 父子层级、拖动调整上级、新增子页、节点别名、折叠与展开。
- 名称搜索与定位、画布平移、缩放、适应画布。
- 编辑后返回首页的保存/放弃/取消保护；重启保留页面目录。
- 移除节点不删除工程文件；文件缺失时明确提示。
- 保留点选、多选、AI 修改、自定义模型、HTML 导出与撤销恢复。

详细操作与数据存储位置见 HOMEPAGE.md。页面目录使用本机路径，不提供跨电脑自动同步。旧工程从最近列表迁移，其他工程可用“打开工程”添加。

## 实际验证结果

- npm test：23/23 通过，0 失败。
- node tests/homepage.e2e.cjs：四组首页源码测试通过，exit=0。
- npm run build:win：成功生成 x64 NSIS 安装包，exit=0。
- npm run test:packaged：对 release/win-unpacked/HTML Studio.exe 运行四套测试，全部 exit=0。

四套打包测试包括核心编辑与模型接口、扩展工作流与恢复、Windows 菜单与退出、思维导图首页。macOS Dock 测试在 Windows 明确跳过。完整记录随交付提供于 Windows-Verification-1.2.0.txt；首页截图在源码包 verification/homepage.png。

## 验证边界

- 模型接口使用本地模拟服务与测试密钥，未调用真实付费模型。
- 安装包未签名，未执行真实安装向导与卸载流程；打包应用本身已运行回归测试。
- 附加的包内文件逐字节比较因 Cindy 审批超时未执行，不列为通过项目。
- Mac 本轮离线，思维导图首页尚未合并、构建或实机验收。
- Windows 首页基于本机 1.1.0 分支；Mac 最新 1.1.3 的模型列表、钥匙串、局部 AI 直接应用及签名调整必须保留。不能用本源码包整份覆盖 Mac 工程，合并接入点见 HOMEPAGE.md。
- Skill 素材更新是辅助能力，本轮未实现编辑器内素材监听或自动同步。

## 交付文件

- HTML-Studio-Setup-1.2.0-x64.exe
- HTML-Studio-Source-1.2.0.zip
- Windows-Verification-1.2.0.txt
- SHA256SUMS-1.2.0.txt

源码包包含编辑器、构建脚本、相关测试、说明和首页截图，不包含 node_modules、用户数据或独立 Skill 示例测试。解压后执行 npm ci，再执行 npm test；启动使用 npm start，Windows 打包使用 npm run build:win。
