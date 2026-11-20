(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  let links=[],active=false,working=false,context=null,selectionEpoch=0;
  const bar=document.createElement('div');bar.className='relation-bar';
  bar.innerHTML='<button id="relation-mode" aria-pressed="false">交互关系图</button><select id="relation-focus" aria-label="查看页面出口"></select><span id="relation-hint">目录连线表示父子分组；切换后查看点击跳转。</span>';
  $('home').insertBefore(bar,$('home').querySelector('.home-content'));
  const panel=document.createElement('section');panel.id='relation-panel';
  panel.innerHTML='<h3>页面交互</h3><p>选中页面后设置点击跳转。</p><button id="relation-add">＋ 添加点击连接</button><div id="relation-list"></div><div class="home-side-actions"><button id="relation-preview">预览关联页面</button><button id="relation-export">导出交互 HTML</button></div><small>以选中页为起点，包含所有可到达页面，导出为一个 HTML。使用已保存的工程内容。</small>';
  $('home-selected-controls').before(panel);
  const dialog=document.createElement('dialog');dialog.id='relation-dialog';
  dialog.innerHTML='<form id="relation-form"><h2>设置点击跳转</h2><p id="relation-source"></p><label>触发元素<select id="relation-element" required></select></label><label>交互名称<input id="relation-label" maxlength="100" required placeholder="例如：查看详情"></label><label>目标页面<select id="relation-target" required></select></label><p class="field-hint">点击连线对应的元素时，跳转优先于该元素原有点击行为。每个元素只能绑定一个目标。</p><p id="relation-error" role="alert"></p><div class="dialog-footer"><button type="button" id="relation-cancel">取消</button><button type="submit" id="relation-save" class="primary">保存连接</button></div></form>';
  document.body.append(dialog);
  async function call(promise){const result=await promise;if(!result?.ok)throw new Error(result?.error||'操作失败');return result.data;}
  async function run(fn){if(working)return;working=true;try{return await fn();}catch(error){window.studioHome.message(error.message,true);}finally{working=false;}}
  function option(value,text){const el=document.createElement('option');el.value=value;el.textContent=text;return el;}
  async function pageData(id){
    const project=await call(window.studio.libraryProject(id));
    // 使用与编辑器相同的序列化，避免自行猜测 GrapesJS 工程结构。
    const headless=grapesjs.init({headless:true,storageManager:false,telemetry:false,allowScripts:false,cssIcons:''});
    try{headless.loadProjectData(project.data);return {id,name:project.name,html:headless.getHtml(),css:headless.getCss(),js:project.js,bodyAttributes:headless.getWrapper().getAttributes()};}
    finally{headless.destroy();}
  }
  function elements(page){
    const doc=new DOMParser().parseFromString(page.html,'text/html');
    const all=[...doc.querySelectorAll('[id]')];
    return all.filter(el=>el.id.length<=200&&all.filter(other=>other.id===el.id).length===1).map(el=>({id:el.id,label:(el.textContent.trim().replace(/\s+/g,' ').slice(0,35)||el.getAttribute('aria-label')||el.tagName.toLowerCase())+' · #'+el.id}));
  }
  async function open(input){
    const nodes=await call(window.studio.libraryList());
    const choices=input.element ? [input.element] : elements(await pageData(input.sourceId));
    if(!choices.length)throw new Error('此页暂无带唯一 ID 的元素。请打开编辑器，选中按钮并点击“连接页面”，自动建立绑定。');
    if(!nodes.length)throw new Error('请先新建一个目标页面。');
    context={...input};
    $('relation-source').textContent='起点：'+(nodes.find(n=>n.id===input.sourceId)?.name||input.sourceName||'当前编辑页面');
    $('relation-element').replaceChildren(...choices.map(el=>option(el.id,el.label)));
    if(input.elementId&&choices.some(el=>el.id===input.elementId))$('relation-element').value=input.elementId;
    $('relation-element').disabled=Boolean(input.element);
    $('relation-target').replaceChildren(...nodes.filter(n=>!n.missing).map(n=>option(n.id,n.name)));
    if(input.targetId)$('relation-target').value=input.targetId;
    else $('relation-target').value=nodes.find(n=>!n.missing&&n.id!==input.sourceId)?.id||nodes[0].id;
    $('relation-label').value=input.label||choices.find(el=>el.id===$('relation-element').value)?.label.split(' · #')[0]||'点击跳转';
    $('relation-error').textContent=input.elementId&&!choices.some(el=>el.id===input.elementId)?'原触发元素已缺失，请选择新的元素。':'';
    dialog.showModal();
  }
  $('relation-cancel').onclick=()=>dialog.close();
  dialog.addEventListener('cancel',event=>{if($('relation-save').disabled)event.preventDefault();});
  $('relation-form').onsubmit=async event=>{
    event.preventDefault();if($('relation-save').disabled)return;
    $('relation-save').disabled=true;$('relation-cancel').disabled=true;$('relation-error').textContent='';
    try{
      const sourceId=context.beforeSave?await context.beforeSave():context.sourceId;
      const elementId=$('relation-element').value;
      if(!elements(await pageData(sourceId)).some(el=>el.id===elementId))throw new Error('触发元素已变化或 ID 重复，请重新选择。');
      await call(window.studio.libraryConnect({id:context.id,sourceId,elementId,targetId:$('relation-target').value,label:$('relation-label').value.trim()}));
      dialog.close();await window.studioHome.refresh();window.studioHome.message('点击连接已保存，可在首页预览关联页面。');
      context.onSaved?.();
    }catch(error){$('relation-error').textContent=error.message;}
    finally{$('relation-save').disabled=false;$('relation-cancel').disabled=false;}
  };
  async function selection(id){
    const epoch=++selectionEpoch;const {nodes}=window.studioHome.state();
    $('relation-focus').replaceChildren(option('','选择页面查看出口'),...nodes.map(n=>option(n.id,n.name)));$('relation-focus').value=id||'';
    for(const key of ['relation-add','relation-preview','relation-export'])$(key).disabled=!id;
    const list=$('relation-list');list.replaceChildren();if(!id)return;
    const outgoing=links.filter(l=>l.sourceId===id),incoming=links.filter(l=>l.targetId===id&&l.sourceId!==id);
    let validIds=null,error='';try{validIds=new Set(elements(await pageData(id)).map(el=>el.id));}catch(e){error=e.message;}
    if(epoch!==selectionEpoch)return;
    if(error){const p=document.createElement('p');p.textContent=error;p.className='error';list.append(p);}
    if(!outgoing.length){const p=document.createElement('p');p.textContent='此页面还没有点击连接。';list.append(p);}
    for(const link of outgoing){
      const row=document.createElement('div');row.className='relation-row';row.dataset.linkId=link.id;
      const edit=document.createElement('button');edit.className='relation-edit';edit.textContent=link.label+' → '+(nodes.find(n=>n.id===link.targetId)?.name||'缺失页面');edit.title='#'+link.elementId;edit.onclick=()=>run(()=>open(link));row.append(edit);
      if(validIds&&!validIds.has(link.elementId)){const warn=document.createElement('small');warn.className='error';warn.textContent='触发元素已删除或 ID 重复，请重新绑定。';row.append(warn);}
      const remove=document.createElement('button');remove.textContent='删除连接';remove.className='relation-delete';remove.onclick=()=>run(async()=>{await call(window.studio.libraryDisconnect(link.id));await window.studioHome.refresh();});row.append(remove);list.append(row);
    }
    if(incoming.length){const label=document.createElement('small');label.textContent='进入此页：'+incoming.map(l=>(nodes.find(n=>n.id===l.sourceId)?.name||'未知')+' / '+l.label).join('；');list.append(label);}
  }
  $('relation-add').onclick=()=>run(()=>open({sourceId:window.studioHome.state().selected}));
  $('relation-mode').onclick=()=>{active=!active;$('relation-mode').setAttribute('aria-pressed',String(active));$('relation-hint').textContent=active?'箭头表示点击跳转；显示所选页面的所有出口。点击连线编辑。':'目录连线表示父子分组；切换后查看点击跳转。';window.studioHome.focus(window.studioHome.state().selected||window.studioHome.state().nodes[0]?.id||null);};
  $('relation-focus').onchange=()=>window.studioHome.focus($('relation-focus').value||null);
  async function publish(preview){
    const entryId=window.studioHome.state().selected;if(!entryId)throw new Error('请先选择起始页面。');
    const currentLinks=await call(window.studio.libraryLinks());const ids=new Set([entryId]);
    for(const id of ids){for(const link of currentLinks.filter(l=>l.sourceId===id))ids.add(link.targetId);if(ids.size>200)throw new Error('可到达页面超过 200 个，请缩小连接范围。');}
    window.studioHome.message('正在收集 '+ids.size+' 个关联页面…');
    const pages=[];let size=0;for(const id of ids){const page=await pageData(id);size+=JSON.stringify(page).length;if(size>50_000_000)throw new Error('关联页面过大，请减少内嵌资源。');pages.push(page);}
    const result=await call(window.studio.libraryPublish({entryId,pages,preview}));
    window.studioHome.message(result?(preview?'已打开关联页面预览。':'交互 HTML 已导出：'+result):'已取消导出。');
  }
  $('relation-preview').onclick=()=>run(()=>publish(true));$('relation-export').onclick=()=>run(()=>publish(false));
  function layout(nodes,selected){
    if(!active)return null;const positions=new Map();if(!selected)return {positions,width:850,height:200};
    const outgoing=links.filter(l=>l.sourceId===selected),destinations=[...new Set(outgoing.map(l=>l.targetId))].filter(id=>id!==selected);
    // 仅布局当前页面及其出口；选择器仍可访问全部页面，避免全图交叉线。
    let y=60;for(const id of destinations){positions.set(id,{x:580,y});y+=Math.max(180,outgoing.filter(l=>l.targetId===id).length*28+100);}
    positions.set(selected,{x:0,y:Math.max(60,(y-120)/2)});
    return {positions,width:824,height:Math.max(240,y+outgoing.filter(l=>l.targetId===selected).length*28)};
  }
  function draw(svg,positions,selected){
    if(!active||!positions.has(selected))return;
    const ns=svg.namespaceURI;
    const make=(tag,attrs={})=>{const el=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);return el;};
    const defs=make('defs'),marker=make('marker',{id:'relation-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto'});marker.append(make('path',{d:'M 0 0 L 10 5 L 0 10 Z',fill:'#356b9a'}));defs.append(marker);svg.append(defs);
    const source=positions.get(selected),counts=new Map();
    for(const link of links.filter(l=>l.sourceId===selected)){
      const target=positions.get(link.targetId);if(!target)continue;const index=counts.get(link.targetId)||0;counts.set(link.targetId,index+1);
      const self=link.targetId===selected,y=self?source.y+140+index*28:target.y+30+index*28;
      const d=self?'M 122 '+(source.y+104)+' L 122 '+y+' L 300 '+y+' L 300 '+(source.y+50)+' L 244 '+(source.y+50):'M 244 '+(source.y+50)+' C 280 '+(source.y+50)+', 280 '+y+', 320 '+y+' L 530 '+y+' L 580 '+(target.y+50);
      const group=make('g',{class:'relation-edge','data-link-id':link.id,tabindex:0,role:'button','aria-label':link.label+'，编辑连接'});
      group.append(make('path',{d,fill:'none',stroke:'#356b9a','stroke-width':2,'marker-end':'url(#relation-arrow)'}));
      const x=self?140:325;group.append(make('rect',{x:x-4,y:y-16,width:200,height:22,rx:5,fill:'#f4f6f3'}));
      const text=make('text',{x,y:y-1,'font-size':12,fill:'#244c70'});text.textContent='点击 · '+(link.label.length>18?link.label.slice(0,18)+'…':link.label);group.append(text);
      const title=make('title');title.textContent=link.label+' (#'+link.elementId+')';group.append(title);
      group.onclick=()=>run(()=>open(link));group.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();run(()=>open(link));}};svg.append(group);
    }
  }
  window.studioRelations={load:async()=>{links=await call(window.studio.libraryLinks());},selection,layout,draw,openEditor:open};
})();
