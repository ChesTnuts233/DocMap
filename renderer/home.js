(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const root=$('home');
  const dialog=$('home-name-dialog');
  let actions,nodes=[],selected=null,scale=1,tx=36,ty=44,layout=new Map(),width=1000,height=700,busy=false,nameAction;
  const collapsed=new Set();
  const selectedIds=new Set();let relationAnchor=null;
  function choose(id,add=false){if(!add)selectedIds.clear();if(id){if(add&&selectedIds.has(id))selectedIds.delete(id);else selectedIds.add(id);}selected=selectedIds.size===1?[...selectedIds][0]:null;updateSelection();}
  const message=(text,error=false)=>{$('home-status').textContent=text;$('home-status').style.color=error?'#a33b36':'';};
  async function call(promise){const result=await promise;if(!result?.ok)throw new Error(result?.error||'操作失败');return result.data;}
  async function run(fn){if(busy)return;busy=true;root.setAttribute('aria-busy','true');try{return await fn();}catch(error){message(error.message,true);}finally{busy=false;root.removeAttribute('aria-busy');}}
  function transform(){ $('home-board').style.transform='translate('+tx+'px,'+ty+'px) scale('+scale+')';$('home-zoom-label').textContent=Math.round(scale*100)+'%'; }
  function fit(){const canvas=$('home-canvas');scale=Math.max(.35,Math.min(1,Math.min((canvas.clientWidth-70)/width,(canvas.clientHeight-70)/height)));tx=Math.max(28,(canvas.clientWidth-width*scale)/2);ty=Math.max(28,(canvas.clientHeight-height*scale)/2);transform();}
  function zoom(next,x,y){next=Math.max(.3,Math.min(1.8,next));const canvas=$('home-canvas');x??=canvas.clientWidth/2;y??=canvas.clientHeight/2;tx=x-(x-tx)*next/scale;ty=y-(y-ty)*next/scale;scale=next;transform();}
  function descendants(id){const result=new Set([id]);let changed=true;while(changed){changed=false;for(const node of nodes)if(result.has(node.parentId)&&!result.has(node.id)){result.add(node.id);changed=true;}}return result;}
  function updateSelection(){
    window.studioRelations?.selection(selected);
    const node=nodes.find(n=>n.id===selected);$('home-selected-controls').hidden=!node;$('home-selected-name').textContent=selectedIds.size>1?'已选择 '+selectedIds.size+' 个页面':node?.name||'页面目录';$('home-selected-info').textContent=selectedIds.size>1?'单选一个页面后可打开编辑、调整层级或设置交互。':node?(node.missing?'文件已移动或删除，可重新打开工程添加。':'单击选中；双击节点或点击“打开编辑”进入页面。'):'单击选中节点；在空白处拖动框选多个节点。';
    document.querySelectorAll('.home-node').forEach(card=>{const chosen=selectedIds.has(card.dataset.nodeId);card.classList.toggle('selected',chosen);card.querySelector('.home-node-open')?.setAttribute('aria-pressed',String(chosen));});if(!node)return;
    const select=$('home-parent');select.replaceChildren();const top=document.createElement('option');top.value='';top.textContent='顶层页面';select.append(top);const excluded=descendants(node.id);
    for(const parent of nodes.filter(n=>!excluded.has(n.id))){const option=document.createElement('option');option.value=parent.id;option.textContent=parent.name;select.append(option);}select.value=node.parentId||'';$('home-selected-path').textContent=node.path;
  }
  function render(){
    const board=$('home-board');board.replaceChildren();layout=new Map();let row=0;let maxDepth=0;
    const children=id=>nodes.filter(n=>(n.parentId||null)===id);
    function place(node,depth){maxDepth=Math.max(maxDepth,depth);const kids=collapsed.has(node.id)?[]:children(node.id);let y;
      if(!kids.length){y=row*156;row++;}else{const ys=kids.map(k=>place(k,depth+1));y=(ys[0]+ys.at(-1))/2;}layout.set(node.id,{x:depth*330,y});return y;
    }
    const relationLayout=window.studioRelations?.layout(nodes,relationAnchor||selected);root.querySelector('.home-map-hint').textContent=relationLayout?'单击选中 · 拖动空白框选 · 空格拖动/中键平移 · 查看出口切换关系':'单击选中 · 双击编辑 · 空白拖动框选 · 空格拖动/中键平移';
    if(relationLayout){layout=relationLayout.positions;width=relationLayout.width;height=relationLayout.height;}
    else{children(null).forEach(node=>place(node,0));width=(maxDepth+1)*330-86;height=Math.max(120,row*156-36);}
    board.style.width=width+'px';board.style.height=height+'px';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('home-edges');svg.setAttribute('width',width);svg.setAttribute('height',height);board.append(svg);
    for(const node of nodes){const pos=layout.get(node.id);if(!pos)continue;const parent=layout.get(node.parentId);if(parent&&!relationLayout){const edge=document.createElementNS(svg.namespaceURI,'path');const sx=parent.x+244,sy=parent.y+52,ex=pos.x,ey=pos.y+52;edge.setAttribute('d','M '+sx+' '+sy+' C '+(sx+45)+' '+sy+', '+(ex-45)+' '+ey+', '+ex+' '+ey);edge.classList.add('home-edge');svg.append(edge);}
      const card=document.createElement('article');card.className='home-node'+(node.missing?' missing':'');card.dataset.nodeId=node.id;card.style.left=pos.x+'px';card.style.top=pos.y+'px';card.draggable=!relationLayout;
      const open=document.createElement('button');open.className='home-node-open';open.title='单击选中；双击进入编辑器';const title=document.createElement('strong');title.textContent=node.name;const detail=document.createElement('span');detail.textContent=node.missing?'文件缺失 · 双击查看提示':node.bundleName?'工程：'+node.bundleName:'HTML 页面 · 双击编辑';open.append(title,detail);open.onclick=event=>choose(node.id,event.ctrlKey||event.metaKey||event.shiftKey);open.ondblclick=event=>{event.preventDefault();if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey)run(()=>actions.open(node.id));};card.append(open);
      card.addEventListener('click',event=>{if(!event.target.closest('button'))choose(node.id,event.ctrlKey||event.metaKey||event.shiftKey);});
      const footer=document.createElement('div');footer.className='home-node-footer';const manage=document.createElement('button');manage.textContent=relationLayout?'查看出口':'整理';manage.onclick=()=>{choose(node.id);if(relationLayout){relationAnchor=node.id;render();fit();}};footer.append(manage);
      const kids=children(node.id);if(kids.length&&!relationLayout){const toggle=document.createElement('button');toggle.textContent=(collapsed.has(node.id)?'展开 ':'收起 ')+kids.length;toggle.setAttribute('aria-expanded',String(!collapsed.has(node.id)));toggle.onclick=()=>{collapsed.has(node.id)?collapsed.delete(node.id):collapsed.add(node.id);render();};footer.append(toggle);}card.append(footer);
      card.addEventListener('dragstart',event=>{event.dataTransfer.setData('application/x-html-studio-node',node.id);event.dataTransfer.effectAllowed='move';});card.addEventListener('dragover',event=>{event.preventDefault();event.stopPropagation();});card.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();const id=event.dataTransfer.getData('application/x-html-studio-node');if(id)run(async()=>{await call(window.studio.libraryMove({id,parentId:node.id}));await refresh();message('页面层级已保存。');});});board.append(card);
    }
    window.studioRelations?.draw(svg,layout,relationAnchor||selected);
    $('home-empty').hidden=nodes.length>0;$('home-count').textContent=nodes.length+' 个页面';updateSelection();search();transform();
  }
  async function refresh(quiet=false){nodes=await call(window.studio.libraryList());await window.studioRelations?.load();for(const id of selectedIds)if(!nodes.some(n=>n.id===id))selectedIds.delete(id);selected=selectedIds.size===1?[...selectedIds][0]:null;if(relationAnchor&&!nodes.some(n=>n.id===relationAnchor))relationAnchor=null;render();if(!quiet)message('共 '+nodes.length+' 个页面 · 单击选中，双击进入编辑器');}
  function search(){const query=$('home-search').value.trim().toLocaleLowerCase(),results=$('home-search-results');results.replaceChildren();document.querySelectorAll('.home-node').forEach(card=>card.classList.toggle('match',Boolean(query)&&nodes.find(n=>n.id===card.dataset.nodeId).name.toLocaleLowerCase().includes(query)));if(!query)return;
    const found=nodes.filter(n=>n.name.toLocaleLowerCase().includes(query));for(const node of found.slice(0,30)){const button=document.createElement('button');button.textContent=node.name;button.onclick=()=>{let parent=node.parentId;while(parent){collapsed.delete(parent);parent=nodes.find(n=>n.id===parent)?.parentId;}choose(node.id);relationAnchor=node.id;$('home-search').value='';render();const p=layout.get(node.id);scale=1;tx=$('home-canvas').clientWidth/2-p.x-122;ty=$('home-canvas').clientHeight/2-p.y-52;transform();};results.append(button);}if(!found.length){const item=document.createElement('span');item.textContent='没有匹配页面';results.append(item);}
  }
  function askName(title,value,callback){$('home-name-title').textContent=title;$('home-name').value=value;nameAction=callback;dialog.showModal();$('home-name').focus();$('home-name').select();}
  function create(parentId=null){askName(parentId?'新建子页面':'新建页面','新页面',name=>actions.create(name,parentId));}
  $('home-name-cancel').onclick=()=>dialog.close();$('home-name-form').onsubmit=event=>{event.preventDefault();const value=$('home-name').value.trim();if(!value)return;dialog.close();run(()=>nameAction(value));};
  $('home-new').onclick=()=>create();$('home-empty-new').onclick=()=>create();$('home-new-child').onclick=()=>create(selected);
  $('home-design').onclick=()=>actions.design();
  $('home-open').onclick=()=>run(()=>actions.openProject());$('home-import').onclick=()=>run(()=>actions.importHtml());$('home-demo').onclick=()=>run(()=>actions.demo());$('home-model').onclick=()=>actions.settings();
  $('home-edit').onclick=()=>selected&&run(()=>actions.open(selected));$('home-rename').onclick=()=>{const node=nodes.find(n=>n.id===selected);if(node)askName('重命名节点',node.name,async name=>{await call(window.studio.libraryRename({id:node.id,name}));await refresh();});};
  $('home-remove').onclick=()=>selected&&run(async()=>{const removed=await call(window.studio.libraryRemove({id:selected}));if(removed)await refresh();});$('home-parent').onchange=()=>selected&&run(async()=>{await call(window.studio.libraryMove({id:selected,parentId:$('home-parent').value||null}));await refresh();});
  $('home-search').oninput=search;$('home-expand').onclick=()=>{collapsed.clear();render();fit();};$('home-fit').onclick=fit;$('home-zoom-in').onclick=()=>zoom(scale*1.2);$('home-zoom-out').onclick=()=>zoom(scale/1.2);
  const canvas=$('home-canvas');canvas.addEventListener('wheel',event=>{event.preventDefault();const r=canvas.getBoundingClientRect();zoom(scale*(event.deltaY<0?1.1:1/1.1),event.clientX-r.left,event.clientY-r.top);},{passive:false});
  StudioSelection.install({surface:canvas,active:()=>document.body.dataset.view==='home'&&!document.querySelector('dialog[open]'),
    canStart:event=>!event.target.closest('.home-node,.home-search-results,.home-empty,.relation-edge'),selected:()=>[...selectedIds],
    candidates:()=>[...$('home-board').querySelectorAll('.home-node')].map(card=>({item:card.dataset.nodeId,rect:card.getBoundingClientRect()})),
    select:ids=>{selectedIds.clear();ids.forEach(id=>selectedIds.add(id));selected=ids.length===1?ids[0]:null;updateSelection();},click:()=>choose(null),escape:()=>choose(null),
    pan:{start:()=>({tx,ty}),move:(dx,dy,start)=>{tx=start.tx+dx;ty=start.ty+dy;transform();}}
  });
  canvas.addEventListener('dragover',event=>event.preventDefault());canvas.addEventListener('drop',event=>{event.preventDefault();const id=event.dataTransfer.getData('application/x-html-studio-node');if(id)run(async()=>{await call(window.studio.libraryMove({id,parentId:null}));await refresh();});});
  window.studioHome={state:()=>({nodes,selected,selectedIds:[...selectedIds]}),refresh,focus:id=>{choose(id);relationAnchor=id;render();fit();},init:async bridge=>{actions=bridge;await refresh();fit();},show:async()=>{document.body.dataset.view='home';await refresh();requestAnimationFrame(fit);},hide:()=>{document.body.dataset.view='editor';},message};
})();
