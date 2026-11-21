(() => {
  'use strict';
  const $=id=>document.getElementById(id);let working=false;
  async function call(promise){const result=await promise;if(!result?.ok)throw new Error(result?.error||'工程包操作未完成。');return result.data;}
  async function run(fn){if(working)return;working=true;const buttons=['bundle-open','bundle-save','bundle-save-all','bundle-frontend'];buttons.forEach(id=>$(id).disabled=true);try{await fn();}catch(error){$('bundle-state').textContent=error.message;window.studioHome.message(error.message,true);}finally{working=false;buttons.forEach(id=>$(id).disabled=false);}}
  function serialize(project,id){
    const editor=grapesjs.init({headless:true,storageManager:false,telemetry:false,allowScripts:false,cssIcons:''});
    try{editor.loadProjectData(project.data);return {id,name:project.name,html:editor.getHtml(),css:(project.uiDesign?(project.uiBaseCss??STUDIO_VIEW_BASE_CSS)+'\n':'')+editor.getCss()+(project.uiDesign?'\n'+STUDIO_DESIGN_PREVIEW_CSS:''),js:project.js,bodyAttributes:editor.getWrapper().getAttributes()};}finally{editor.destroy();}
  }
  function toProject(page){
    const editor=grapesjs.init({headless:true,storageManager:false,telemetry:false,allowScripts:false,cssIcons:''});
    try{
      const parsed=editor.Parser.parseHtml(page.html);
      const project={format:'html-studio-v2',name:page.name,data:{pages:[{component:{tagName:'body',attributes:page.bodyAttributes||{},components:parsed.html}}],styles:[...(parsed.css||[]),...editor.Parser.parseCss(page.css||'')]},js:page.js||'',activity:[]};
      if(page.uiDesign)project.uiDesign=page.uiDesign;if(page.uiBaseCss!==undefined)project.uiBaseCss=page.uiBaseCss;return project;
    }finally{editor.destroy();}
  }
  function saved(result){$('bundle-state').textContent=result?'已保存 '+result.pages+' 个页面、'+result.links+' 条交互连接：'+result.path:'已取消保存。';}
  $('bundle-frontend').onclick=()=>run(async()=>{
    $('bundle-state').textContent='正在收集 Editor 的所有界面、弹窗和前端源码…';
    const source=await call(window.studio.bundleFrontend());const nodes=source.nodes.map(node=>{const project=toProject(node.page);return {id:node.id,project,page:serialize(project,node.id)};});
    saved(await call(window.studio.bundleFrontendExport({nodes})));
  });
  async function save(all){
    if(!all&&window.studioHome.state().selectedIds?.length>1)throw new Error('请单选此工程的一个节点再保存工程包，或点击“打包全部页面”。');
    const selectedId=all?null:window.studioHome.state().selected;
    $('bundle-state').textContent='正在打包页面内容和节点关系…';
    const snapshot=await call(window.studio.bundleSnapshot(selectedId));
    const pages=snapshot.nodes.map(node=>serialize(node.project,node.id));
    saved(await call(window.studio.bundleExport({selectedId,pages,snapshotHash:snapshot.snapshotHash})));
  }
  $('bundle-save').onclick=()=>run(()=>save(false));$('bundle-save-all').onclick=()=>run(()=>save(true));
  $('bundle-open').onclick=()=>run(async()=>{
    const result=await call(window.studio.bundleImport());if(!result){$('bundle-state').textContent='已取消打开。';return;}
    await window.studioHome.refresh();window.studioHome.focus(result.entryId);
    $('bundle-state').textContent='已打开“'+result.name+'”：'+result.pages+' 个页面，'+result.links+' 条连接。点节点编辑，返回后“保存工程包”保存同一工程。';
  });
})();
