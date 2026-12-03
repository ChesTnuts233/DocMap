(() => {
  'use strict';
  const $=id=>document.getElementById(id);let working=false;
  async function call(promise){const result=await promise;if(!result?.ok)throw new Error(result?.error||'工程包操作未完成。');return result.data;}
  async function run(fn){if(working)return;working=true;const buttons=['bundle-open','bundle-save','bundle-save-all','bundle-frontend'];buttons.forEach(id=>$(id).disabled=true);try{await fn();}catch(error){$('bundle-state').textContent=error.message;window.studioHome.message(error.message,true);}finally{working=false;buttons.forEach(id=>$(id).disabled=false);}}
  async function render(items){
    if(document.body.dataset.tool==='canvas')return call(window.studio.renderItems(items));
    return items.map(item=>{const project=item.project||StudioSerialize.project(item.page);return {id:item.id,project,page:StudioSerialize.page(project,item.id)};});
  }
  function saved(result){$('bundle-state').textContent=result?'已保存 '+result.pages+' 个页面、'+result.links+' 条交互连接：'+result.path:'已取消保存。';}
  $('bundle-frontend').onclick=()=>run(async()=>{
    $('bundle-state').textContent='正在收集 Editor 的所有界面、弹窗和前端源码…';
    const source=await call(window.studio.bundleFrontend());const nodes=await render(source.nodes.map(node=>({id:node.id,page:node.page})));
    saved(await call(window.studio.bundleFrontendExport({nodes})));
  });
  async function save(all){
    if(!all&&window.studioHome.state().selectedIds?.length>1)throw new Error('请单选此工程的一个节点再保存工程包，或点击“打包全部页面”。');
    const selectedId=all?null:window.studioHome.state().selected;
    $('bundle-state').textContent='正在打包页面内容和节点关系…';
    const snapshot=await call(window.studio.bundleSnapshot(selectedId));
    const pages=(await render(snapshot.nodes.map(node=>({id:node.id,project:node.project})))).map(item=>item.page);
    saved(await call(window.studio.bundleExport({selectedId,pages,snapshotHash:snapshot.snapshotHash})));
  }
  $('bundle-save').onclick=()=>run(()=>save(false));$('bundle-save-all').onclick=()=>run(()=>save(true));
  $('bundle-open').onclick=()=>run(async()=>{
    const result=await call(window.studio.bundleImport());if(!result){$('bundle-state').textContent='已取消打开。';return;}
    await window.studioHome.refresh();window.studioHome.focus(result.entryId);
    $('bundle-state').textContent='已打开“'+result.name+'”：'+result.pages+' 个页面，'+result.links+' 条连接。点节点编辑，返回后“保存工程包”保存同一工程。';
  });
})();
