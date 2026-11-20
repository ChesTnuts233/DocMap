#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { isUtf8 } = require('node:buffer');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const idPattern = /^[a-z][a-z0-9-]{0,63}$/;
const ignored = new Set(['node_modules','vendor','dist','build','coverage','release','__pycache__','credentials.json','id_rsa','id_ed25519']);
const extensions = new Set('.html .htm .md .mdx .txt .js .mjs .cjs .jsx .ts .tsx .json .css .scss .sass .less .py .go .rs .java .kt .swift .c .h .cpp .hpp .cs .php .rb .vue .svelte .yaml .yml .toml .sql .sh .ps1 .xml'.split(' '));
const fail = message => { throw new Error(message); };
const inside = (base, file) => { const r = path.relative(base,file); return r === '' || (!r.startsWith('..'+path.sep) && r !== '..' && !path.isAbsolute(r)); };
function noSymlinks(file) {
  let current = path.resolve(file);
  while (true) { if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) fail('拒绝符号链接路径：'+current); const parent=path.dirname(current); if(parent===current)break; current=parent; }
}
// macOS 的 /var、/tmp 等系统祖先可能是链接；将用户选定根目录规范化，仍拒绝根本身和扫描到的子链接。
function canonicalRoot(file) {
  const absolute=path.resolve(file); let current=absolute; const tail=[];
  while(!fs.existsSync(current)) {
    try { if(fs.lstatSync(current).isSymbolicLink())fail('拒绝失效符号链接：'+current); } catch(error) { if(error.code!=='ENOENT')throw error; }
    const parent=path.dirname(current); if(parent===current)fail('路径没有可访问的根目录'); tail.unshift(path.basename(current)); current=parent;
  }
  if(current===absolute&&fs.lstatSync(current).isSymbolicLink())fail('拒绝符号链接根目录：'+current);
  return path.join(fs.realpathSync(current),...tail);
}
function target(base,relative) {
  if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.split('/').includes('..')||path.isAbsolute(relative))fail('输出相对路径无效');
  const file=path.resolve(base,relative); if(!inside(base,file)||file===base)fail('输出路径越界'); noSymlinks(file); return file;
}
function loadConfig(file) {
  const base=path.dirname(path.resolve(file)), config=JSON.parse(fs.readFileSync(file,'utf8'));
  if(config.version!==1||!Array.isArray(config.sources)||!config.sources.length||typeof config.output!=='string'||!config.output)fail('配置需要 version=1、sources 和独立 output');
  const output=canonicalRoot(path.resolve(base,config.output)); noSymlinks(output); const ids=new Set();
  const sources=config.sources.map(item=>{
    if(!idPattern.test(item.id)||ids.has(item.id)||typeof item.path!=='string'||!item.path)fail('来源别名重复或路径无效'); ids.add(item.id);
    const location=canonicalRoot(path.resolve(base,item.path)); noSymlinks(location);
    if(!fs.existsSync(location))fail('来源不存在：'+item.id);
    if(inside(output,location))fail('output 不能等于或包含素材目录');
    const stat=fs.statSync(location); if(!stat.isFile()&&!stat.isDirectory())fail('来源必须是文件或目录'); return {id:item.id,location};
  });
  if(config.exclude&&(!Array.isArray(config.exclude)||config.exclude.some(v=>typeof v!=='string')))fail('exclude 必须是名称数组');
  const maxBytes=config.maxBytes??1048576; if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>16777216)fail('maxBytes 需为 1 到 16777216 的整数');
  return {...config,output,sources,maxBytes,exclude:new Set([...ignored,...(config.exclude||[])])};
}
function scan(config) {
  const files={}, skipped=[];
  function visit(location,key) {
    if(inside(config.output,location))return;
    const name=path.basename(location), stat=fs.lstatSync(location);
    if(stat.isSymbolicLink()){skipped.push({path:key,reason:'symbolic-link'});return;}
    if(name.startsWith('.')||config.exclude.has(name)||/(?:secret|credential|private[-_]?key)/i.test(name)){skipped.push({path:key,reason:'excluded'});return;}
    if(stat.isDirectory()){for(const child of fs.readdirSync(location).sort())visit(path.join(location,child),key+'/'+child);}
    else if(stat.isFile()) {
      if(!extensions.has(path.extname(name).toLowerCase())){skipped.push({path:key,reason:'unsupported-type'});return;}
      if(stat.size>config.maxBytes){skipped.push({path:key,reason:'too-large'});return;}
      const content=fs.readFileSync(location);
      if(content.includes(0)||!isUtf8(content)){skipped.push({path:key,reason:'not-utf8-text'});return;}
      files[key]={sha256:hash(content),bytes:content.length,lines:content.toString('utf8').split(/\r?\n/).length};
    }
  }
  for(const source of config.sources){if(fs.statSync(source.location).isDirectory()){for(const child of fs.readdirSync(source.location).sort())visit(path.join(source.location,child),source.id+'/'+child);}else visit(source.location,source.id+'/'+path.basename(source.location));}
  const sorted=Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b,'en'))); skipped.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  if(!Object.keys(sorted).length)fail('没有可扫描的 UTF-8 素材，请检查路径与排除规则');
  return {sourceDigest:hash(JSON.stringify({files:sorted,skipped})),files:sorted,skipped};
}
function readState(output) {
  const file=target(output,'.atlas-state.json'); if(!fs.existsSync(file))return null;
  const state=JSON.parse(fs.readFileSync(file,'utf8')); if(state.version!==1||!state.files||!state.snapshot?.files||!state.graph?.topics)fail('生成状态损坏，停止覆盖');
  for(const key of Object.keys(state.files))target(output,key); return state;
}
function validateGraph(graph) {
  if(graph.version!==1||typeof graph.title!=='string'||!graph.title.trim()||!Array.isArray(graph.topics)||!graph.topics.length)fail('图谱需要 version=1、title 和 topics');
  const topics=new Map();
  for(const topic of graph.topics) {
    if(!idPattern.test(topic.id)||/^(index|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(topic.id)||topics.has(topic.id))fail('主题 ID 无效、保留或重复');
    if(typeof topic.title!=='string'||!topic.title.trim()||typeof topic.summary!=='string')fail('主题缺少标题或概要');
    if(!Array.isArray(topic.sources)||!topic.sources.length)fail('每个主题必须绑定来源：'+topic.id);
    for(const ref of topic.sources){
      if(typeof ref.path!=='string'||!/^[a-z][a-z0-9-]*\//.test(ref.path)||ref.path.includes('\\')||ref.path.split('/').includes('..'))fail('来源引用无效：'+topic.id);
      if(ref.symbol!==undefined&&typeof ref.symbol!=='string')fail('symbol 必须是字符串');
      if(ref.lines!==undefined&&(!Array.isArray(ref.lines)||ref.lines.length!==2||ref.lines.some(v=>!Number.isSafeInteger(v))||ref.lines[0]<1||ref.lines[1]<ref.lines[0]||ref.path.endsWith('/')))fail('来源行号无效：'+topic.id);
    }
    if(topic.sections&&(!Array.isArray(topic.sections)||topic.sections.some(s=>typeof s.heading!=='string'||typeof s.text!=='string')))fail('sections 必须是 heading/text 数组');
    topics.set(topic.id,topic);
  }
  for(const topic of graph.topics) {
    const ancestors=new Set([topic.id]);let current=topic;
    while(current.parent!=null){if(!topics.has(current.parent))fail('父节点不存在：'+current.id);if(ancestors.has(current.parent))fail('目录存在循环：'+topic.id);ancestors.add(current.parent);current=topics.get(current.parent);}
    for(const field of ['dependsOn','related'])if(topic[field]&&(!Array.isArray(topic[field])||topic[field].some(id=>!topics.has(id)||id===topic.id)))fail(field+' 存在无效主题：'+topic.id);
    if(!topic.flow)continue; const {nodes,edges}=topic.flow;
    if(!Array.isArray(nodes)||!nodes.length||!Array.isArray(edges))fail('流程缺少 nodes/edges：'+topic.id);
    const nodeIds=new Set();
    for(const node of nodes){if(!idPattern.test(node.id)||nodeIds.has(node.id)||typeof node.label!=='string'||!node.label.trim()||!['start','process','decision','end'].includes(node.type))fail('流程节点无效：'+topic.id);nodeIds.add(node.id);}
    const seen=new Set();
    for(const edge of edges){if(!nodeIds.has(edge.from)||!nodeIds.has(edge.to)||typeof edge.label!=='string'||!edge.label.trim())fail('流程边无效：'+topic.id);const key=JSON.stringify(edge);if(seen.has(key))fail('重复流程边：'+topic.id);seen.add(key);}
    for(const node of nodes){const outgoing=edges.filter(e=>e.from===node.id);if(node.type==='decision'&&(outgoing.length<2||new Set(outgoing.map(e=>e.label)).size!==outgoing.length))fail('判断节点需要至少两个不同标签的出口：'+node.id);if(node.type==='end'&&outgoing.length)fail('结束节点不能有出口：'+node.id);}
  }
  return topics;
}
function matches(reference,key){return reference.endsWith('/')?key.startsWith(reference):key===reference;}
function evidence(topic,snapshot){
  const result=[];
  for(const ref of topic.sources){const keys=Object.keys(snapshot.files).filter(k=>matches(ref.path,k));if(!keys.length)fail('来源已删除或未扫描：'+ref.path+'（'+topic.id+'）');for(const key of keys){if(ref.lines&&ref.lines[1]>snapshot.files[key].lines)fail('行号超出文件：'+key);result.push({...ref,path:key,sha256:snapshot.files[key].sha256});}}
  return result;
}
function plan(config,graph,snapshot){
  validateGraph(graph);const state=readState(config.output),old=state?.snapshot.files||{};
  const added=Object.keys(snapshot.files).filter(k=>!old[k]),modified=Object.keys(snapshot.files).filter(k=>old[k]&&old[k].sha256!==snapshot.files[k].sha256),deleted=Object.keys(old).filter(k=>!snapshot.files[k]);
  const changed=[...added,...modified,...deleted],previous=new Map((state?.graph.topics||[]).map(t=>[t.id,t]));
  const affected=new Set(graph.topics.filter(t=>!previous.has(t.id)||JSON.stringify(t)!==JSON.stringify(previous.get(t.id))||t.sources.some(r=>changed.some(k=>matches(r.path,k)))).map(t=>t.id));
  for(const oldTopic of previous.values()) {
    const nextTopic=graph.topics.find(t=>t.id===oldTopic.id);
    if((!nextTopic||nextTopic.parent!==oldTopic.parent)&&oldTopic.parent&&graph.topics.some(t=>t.id===oldTopic.parent))affected.add(oldTopic.parent);
  }
  let progress=true;while(progress){progress=false;for(const topic of graph.topics){if(!affected.has(topic.id)&&((topic.dependsOn||[]).some(id=>affected.has(id))||graph.topics.some(c=>c.parent===topic.id&&affected.has(c.id)))){affected.add(topic.id);progress=true;}}}
  return {added,modified,deleted,affectedTopics:[...affected],removedTopics:[...previous.keys()].filter(id=>!graph.topics.some(t=>t.id===id)),unmappedSources:Object.keys(snapshot.files).filter(k=>!graph.topics.some(t=>t.sources.some(r=>matches(r.path,k)))),missingSources:graph.topics.flatMap(t=>t.sources.filter(r=>!Object.keys(snapshot.files).some(k=>matches(r.path,k))).map(r=>({topic:t.id,path:r.path}))),stale:graph.sourceDigest!==snapshot.sourceDigest,sourceDigest:snapshot.sourceDigest,skipped:snapshot.skipped};
}
const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const md=value=>String(value??'').replace(/[\\*_{}\[\]<>|]/g,'\\$&').replaceAll(String.fromCharCode(96),'\\'+String.fromCharCode(96));
function shell(title,body,prefix=''){
  return '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'self\'; script-src \'self\'; img-src \'self\' data:; base-uri \'none\'; form-action \'none\'"><title>'+html(title)+'</title><link rel="stylesheet" href="'+prefix+'assets/atlas.css"><script defer src="'+prefix+'assets/atlas.js"></script></head><body>'+body+'<footer>基于素材的静态文档 · 流程边表示已声明关系，不代表运行测试结果</footer></body></html>\n';
}
function render(graph,snapshot){
  const result={},topics=new Map(graph.topics.map(t=>[t.id,t])),children=id=>graph.topics.filter(t=>(t.parent??null)===id);
  function tree(parent){return '<ul'+(parent===null?' class="map"':' id="children-'+parent+'"')+'>'+children(parent).map(t=>'<li data-topic="'+t.id+'"><div class="node-card"><a href="pages/'+t.id+'.html">'+html(t.title)+'<small>'+html(t.summary)+'</small></a>'+(children(t.id).length?'<button data-toggle="'+t.id+'" aria-expanded="true" aria-controls="children-'+t.id+'" aria-label="展开或收起'+html(t.title)+'">收起</button>':'')+'</div>'+(children(t.id).length?tree(t.id):'')+'</li>').join('')+'</ul>';}
  result['index.html']=shell(graph.title,'<header><p class="muted">HTML 页面思维导图</p><h1>'+html(graph.title)+'</h1><label for="search">搜索页面</label><input id="search" type="search" placeholder="输入标题或摘要"><div class="toolbar"><button id="expand-all">全部展开</button><button id="collapse-all">全部收起</button><a href="docs/index.md">Markdown 目录</a></div><p id="search-status" aria-live="polite"></p></header><main>'+tree(null)+'</main>');
  result['docs/index.md']='# '+md(graph.title)+'\n\n[HTML 思维导图](../index.html)\n\n'+graph.topics.map(t=>'- ['+md(t.title)+']('+t.id+'.md) · '+(t.parent?'上级：'+md(topics.get(t.parent).title)+' · ':'')+md(t.summary)).join('\n')+'\n';
  for(const topic of graph.topics){
    const refs=evidence(topic,snapshot),crumbs=[];let parent=topic.parent;
    while(parent!=null){const t=topics.get(parent);crumbs.unshift('<a href="'+t.id+'.html">'+html(t.title)+'</a>');parent=t.parent;}
    let body='<header><nav class="crumbs"><a href="../index.html">思维导图</a>'+crumbs.join(' → ')+'</nav><h1>'+html(topic.title)+'</h1><p>'+html(topic.summary)+'</p><a href="../docs/'+topic.id+'.md">对应 Markdown</a></header><main>';
    let doc='# '+md(topic.title)+'\n\n'+md(topic.summary)+'\n\n[思维导图](../index.html) · [HTML 页面](../pages/'+topic.id+'.html)\n';
    for(const section of topic.sections||[]){body+='<section class="panel"><h2>'+html(section.heading)+'</h2><p class="prose">'+html(section.text)+'</p></section>';doc+='\n## '+md(section.heading)+'\n\n'+md(section.text)+'\n';}
    if(topic.flow){
      const {nodes,edges}=topic.flow,lookup=new Map(nodes.map((n,i)=>[n.id,{...n,number:i+1}]));
      body+='<section class="flow"><h2>流程图</h2><p class="muted">每段显示一个步骤及全部出口。点击箭头目标跳到对应步骤；编号用于连接，不表示必须顺序执行。</p>';doc+='\n## 流程图\n\n';
      const quote=v=>String(v).replace(/&/g,'#38;').replace(/"/g,'#quot;').replace(/</g,'#lt;').replace(/>/g,'#gt;').replace(/\|/g,'#124;').replace(/[\r\n]+/g,' '),mermaid=['flowchart TD'];
      for(const node of nodes){
        const outgoing=edges.filter(e=>e.from===node.id),number=lookup.get(node.id).number;
        body+='<section class="step" data-type="'+node.type+'" id="flow-'+node.id+'"><div class="step-title">['+number+'] '+html(node.label)+'</div>';
        if(outgoing.length)body+='<div class="branches">'+outgoing.map(e=>'<a class="branch" href="#flow-'+e.to+'"><span class="branch-label">'+html(e.label)+'</span><span class="arrow" aria-hidden="true">↓</span><span>['+lookup.get(e.to).number+'] '+html(lookup.get(e.to).label)+'</span></a>').join('')+'</div>';
        else body+='<p class="muted">'+(node.type==='end'?'流程结束':'素材未提供后续步骤')+'</p>';
        body+='</section>';const shape=node.type==='decision'?['{','}']:['[',']'];mermaid.push('  n'+number+shape[0]+'"'+quote(node.label)+'"'+shape[1]);
      }
      for(const edge of edges)mermaid.push('  n'+lookup.get(edge.from).number+' -->|"'+quote(edge.label)+'"| n'+lookup.get(edge.to).number);
      const fence=String.fromCharCode(96).repeat(3);doc+=fence+'mermaid\n'+mermaid.join('\n')+'\n'+fence+'\n\n';
      doc+=edges.map(e=>'- ['+lookup.get(e.from).number+'] '+md(lookup.get(e.from).label)+' → **'+md(e.label)+'** → ['+lookup.get(e.to).number+'] '+md(lookup.get(e.to).label)).join('\n')+'\n';body+='</section>';
    }
    const linked=[...new Set([...children(topic.id).map(t=>t.id),...(topic.dependsOn||[]),...(topic.related||[])])];
    if(linked.length){body+='<section class="panel"><h2>相关页面</h2><div class="relations">'+linked.map(id=>'<a href="'+id+'.html">'+html(topics.get(id).title)+'</a>').join('')+'</div></section>';doc+='\n## 相关页面\n\n'+linked.map(id=>'- ['+md(topics.get(id).title)+']('+id+'.md)').join('\n')+'\n';}
    body+='<section class="panel"><h2>素材依据</h2><ul class="sources">';doc+='\n## 素材依据\n\n';
    for(const ref of refs){const label=ref.path+(ref.symbol?' · '+ref.symbol:'')+(ref.lines?' · L'+ref.lines.join('–L'):'');body+='<li><span>'+html(label)+'</span><div class="digest">SHA256 '+ref.sha256+'</div></li>';doc+='- '+md(label)+'\n  - SHA256: '+ref.sha256+'\n';}
    body+='</ul></section></main>';result['pages/'+topic.id+'.html']=shell(topic.title,body,'../');result['docs/'+topic.id+'.md']=doc;
  }
  result['atlas-map.json']=JSON.stringify(graph,null,2)+'\n';for(const asset of ['atlas.css','atlas.js'])result['assets/'+asset]=fs.readFileSync(path.join(__dirname,'../assets',asset),'utf8');return result;
}
function validateLinks(files){
  for(const [file,content] of Object.entries(files)){if(!file.endsWith('.html'))continue;for(const match of content.matchAll(/\b(?:href|src)="([^"]+)"/g)){
    const url=match[1];if(/^[a-z]+:/i.test(url)||url.startsWith('//'))fail('产物包含外部资源或链接：'+file);
    const [name,anchor]=url.split('#'),destination=name?path.posix.normalize(path.posix.join(path.posix.dirname(file),name)):file;
    if(!(destination in files))fail('内部链接目标不存在：'+file+' -> '+destination);if(anchor&&!files[destination].includes('id="'+anchor+'"'))fail('流程锚点不存在：'+anchor);
  }}
}
function writeBatch(output,batch){
  const committed=[];
  try{for(const [name,content] of Object.entries(batch)){
    const file=target(output,name),old=fs.existsSync(file)?fs.readFileSync(file):null;fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp-'+crypto.randomUUID();
    try{fs.writeFileSync(temp,content,{flag:'wx'});fs.renameSync(temp,file);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}committed.push({file,old});
  }}catch(error){const failures=[];for(const {file,old} of committed.reverse()){try{if(old===null)fs.unlinkSync(file);else fs.writeFileSync(file,old);}catch{failures.push(file);}}fail('写入失败，已尝试回滚：'+error.message+(failures.length?'；需恢复：'+failures.join(', '):''));}
}
function build(config,graph){
  const snapshot=scan(config);validateGraph(graph);if(graph.sourceDigest!==snapshot.sourceDigest)fail('素材指纹已变化：先重新 scan、复核受影响内容，再更新图谱 sourceDigest');
  const report=plan(config,graph,snapshot),state=readState(config.output),files=render(graph,snapshot);validateLinks(files);const conflicts=[],writes={};
  for(const [name,content] of Object.entries(files)){const file=target(config.output,name),actual=fs.existsSync(file)?hash(fs.readFileSync(file)):null;if(actual&&(!state?.files[name]||actual!==state.files[name]))conflicts.push(name);else if(actual!==hash(content))writes[name]=content;}
  if(conflicts.length)fail('检测到手工修改或未托管文件，未写入任何产物：'+conflicts.join(', '));
  const orphaned=Object.keys(state?.files||{}).filter(name=>!(name in files));
  const next={version:1,snapshot,graph,files:Object.fromEntries(Object.entries(files).map(([name,content])=>[name,hash(content)]))};
  if(JSON.stringify(state)!==JSON.stringify(next))writes['.atlas-state.json']=JSON.stringify(next,null,2)+'\n';
  if(scan(config).sourceDigest!==snapshot.sourceDigest)fail('生成期间素材发生变化，未写入产物，请重新复核');
  writeBatch(config.output,writes);
  return {...report,written:Object.keys(writes),unchanged:Object.keys(files).length-Object.keys(writes).filter(k=>k!=='.atlas-state.json').length,orphaned,output:config.output};
}
function check(config){
  const state=readState(config.output);if(!state)fail('没有生成状态');const files={};
  for(const [name,digest] of Object.entries(state.files)){const file=target(config.output,name);if(!fs.existsSync(file))fail('缺失产物：'+name);const content=fs.readFileSync(file);if(hash(content)!==digest)fail('产物被修改：'+name);files[name]=content.toString('utf8');}
  validateGraph(state.graph);validateLinks(files);const current=scan(config);if(current.sourceDigest!==state.snapshot.sourceDigest)fail('素材已变化，文档待更新');
  return {ok:true,files:Object.keys(files).length,topics:state.graph.topics.length,sourceDigest:current.sourceDigest};
}
if(require.main===module){try{
  const [command,...args]=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){if(!['--config','--graph'].includes(args[i])||!args[i+1])fail('使用 scan/plan/build/check --config 路径 [--graph 路径]');options[args[i].slice(2)]=args[i+1];}
  if(!options.config)fail('缺少 --config');const config=loadConfig(options.config);let result;
  if(command==='scan')result=scan(config);else if(command==='check')result=check(config);else if(['plan','build'].includes(command)){if(!options.graph)fail('缺少 --graph');const graph=JSON.parse(fs.readFileSync(options.graph,'utf8'));result=command==='plan'?plan(config,graph,scan(config)):build(config,graph);}else fail('未知命令');console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={loadConfig,scan,plan,build,check,validateGraph,render};
