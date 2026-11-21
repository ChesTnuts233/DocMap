const fs=require('node:fs'),path=require('node:path');
const {source}=require('./ui-design.cjs');
const {parse}=require('../renderer/design-contract.js');
function frontendProject(root=path.resolve(__dirname,'..')) {
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const baseCss=['style.css','home.css','relations.css','design.css'].map(file=>read('renderer/'+file)).join('\n');
  const nodes=['home','workspace','settings'].map(id=>{const page=source(id,root);page.uiBaseCss=baseCss;return {id,name:page.name,parentId:id==='home'?null:id==='workspace'?'home':'workspace',page};});
  const doc=parse(read('renderer/views/dialogs.html'));
  const titles={'node-tools':'元素浮动工具','design-dialog':'界面设计选择','node-dialog':'节点 AI 修改','new-dialog':'新建页面','recovery-dialog':'草稿恢复','code-dialog':'页面代码','report-dialog':'操作报告','home-name-dialog':'页面命名','relation-dialog':'交互连接设置'};
  for(const el of [...doc.body.children]) {
    if(!el.id)continue;el.removeAttribute('hidden');if(el.localName==='dialog')el.setAttribute('open','');
    nodes.push({id:el.id,name:titles[el.id]||el.id,parentId:el.id==='home-name-dialog'?'home':'workspace',page:{name:titles[el.id]||el.id,html:el.outerHTML,css:baseCss+'\ndialog[open]{display:block;position:relative;margin:32px auto;max-width:calc(100% - 32px)}body{overflow:auto}#node-tools{position:relative;margin:40px;display:inline-flex}',js:'',bodyAttributes:{'data-view':'editor'}}});
  }
  // 从现有点击绑定映射界面打开关系；目录父子线与交互线分开。
  const routes=[['home','home-model','settings','模型设置','dialog'],['home','home-new','home-name-dialog','新建页面命名','dialog'],['home','home-design','design-dialog','选择界面模板','dialog'],['home','home-demo','workspace','打开编辑工作台','navigate'],['home','home-edit','workspace','编辑选中页面','navigate'],['workspace','back-home','home','返回节点图首页','navigate'],['workspace','settings-open','settings','打开模型设置','dialog'],['workspace','new-project','new-dialog','选择页面模板','dialog'],['workspace','code-open','code-dialog','编辑页面代码','dialog'],['workspace','connect-page','relation-dialog','连接目标页面','dialog'],['home','relation-add','relation-dialog','增加页面交互','dialog'],['node-tools','node-ai','node-dialog','AI 修改选中节点','dialog'],['node-tools','node-properties','workspace','打开属性面板','state']];
  const links=routes.map(([sourceId,elementId,targetId,label,kind],i)=>({id:'frontend-link-'+i,sourceId,elementId,targetId,label,kind}));
  const sources={};
  function collect(dir){for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){const file=dir+'/'+entry.name;if(entry.isDirectory())collect(file);else if(entry.isFile()&&/\.(html|css|js|json)$/.test(file))sources['source/'+file]=read(file);}}
  collect('renderer');sources['source/package.json']=read('package.json');
  sources['source/README.md']='这是 HTML Editor 自身前端的整体工程。pages/ 为当前可编辑页面及 HTML 快照；relations.json 保存点击动作与目标节点，manifest.json 保存目录层级。source/ 是导出时的基线源码附件，只作为 agent 接入依据，编辑页面不会自动改写这些附件。工作台/首页/设置保留 UI 契约与插槽；其他弹窗作为静态设计页面。预览中的跨页面连接是界面关系示意，dialog/state 关系的真实行为仍由控制器实现。此包不包含用户 API Key、配置、页面库或电脑绝对路径。\n';
  return {name:'HTML Editor 前端 '+JSON.parse(read('package.json')).version,entryId:'home',nodes,links,sources};
}
module.exports={frontendProject};
