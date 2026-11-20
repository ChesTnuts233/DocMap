const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {loadConfig,scan,plan,build,check,validateGraph}=require('./atlas.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'html-atlas-test-'));t.after(()=>{if(path.basename(root).startsWith('html-atlas-test-')&&path.dirname(root)===fs.realpathSync(os.tmpdir()))fs.rmSync(root,{recursive:true,force:true});});
  fs.mkdirSync(path.join(root,'source'));fs.writeFileSync(path.join(root,'source','orders.js'),'export function createOrder(valid) {\n  if (!valid) return "error";\n  return "created";\n}\n');fs.writeFileSync(path.join(root,'source','readme.md'),'# 订单系统\n可以创建订单。\n');
  fs.writeFileSync(path.join(root,'atlas.config.json'),JSON.stringify({version:1,sources:[{id:'app',path:'./source'}],output:'./html-atlas'}));
  const config=loadConfig(path.join(root,'atlas.config.json'));
  const graph={version:1,title:'订单系统',sourceDigest:scan(config).sourceDigest,topics:[
    {id:'overview',title:'总览',parent:null,summary:'订单模块',sources:[{path:'app/'}]},
    {id:'create-order',title:'创建订单',parent:'overview',summary:'检查参数并创建',sources:[{path:'app/orders.js',symbol:'createOrder',lines:[1,4]}],flow:{nodes:[{id:'check',label:'参数有效？',type:'decision'},{id:'save',label:'创建订单',type:'end'},{id:'retry',label:'修正参数',type:'process'}],edges:[{from:'check',to:'save',label:'是'},{from:'check',to:'retry',label:'否'},{from:'retry',to:'check',label:'重试'}]}},
    {id:'usage',title:'使用说明',parent:'overview',summary:'使用入口',sources:[{path:'app/readme.md'}]}
  ]};return {root,config,graph};
}
test('首次生成：每个主题都有 HTML/Markdown，流程分支和回环保留',t=>{
  const {config,graph}=fixture(t);const result=build(config,graph);assert.equal(check(config).topics,3);
  for(const topic of graph.topics){assert.ok(fs.existsSync(path.join(config.output,'pages',topic.id+'.html')));assert.ok(fs.existsSync(path.join(config.output,'docs',topic.id+'.md')));}
  const page=fs.readFileSync(path.join(config.output,'pages/create-order.html'),'utf8');assert.ok(page.includes('href="#flow-check"'));assert.ok(page.includes('重试'));assert.ok(result.written.length>0);
});
test('无变动不重写，素材变化只更新相关页面并阻止旧指纹生成',t=>{
  const {root,config,graph}=fixture(t);build(config,graph);const file=path.join(config.output,'pages/usage.html'),before=fs.statSync(file).mtimeMs;
  assert.deepEqual(build(config,graph).written,[]);
  fs.appendFileSync(path.join(root,'source/orders.js'),'// 新增参数校验说明\n');const report=plan(config,graph,scan(config));
  assert.deepEqual(report.modified,['app/orders.js']);assert.deepEqual(new Set(report.affectedTopics),new Set(['overview','create-order']));assert.throws(()=>build(config,graph),/指纹/);
  graph.sourceDigest=scan(config).sourceDigest;graph.topics[1].summary+='（已复核新增说明）';const next=build(config,graph);assert.ok(!next.written.includes('pages/usage.html'));assert.equal(fs.statSync(file).mtimeMs,before);assert.equal(check(config).ok,true);
});
test('手改生成文件时在写入前阻止覆盖',t=>{
  const {config,graph}=fixture(t);build(config,graph);const index=fs.readFileSync(path.join(config.output,'index.html'),'utf8');const file=path.join(config.output,'pages/create-order.html');fs.appendFileSync(file,'手工内容');graph.title='新的目录标题';
  assert.throws(()=>build(config,graph),/手工修改/);assert.equal(fs.readFileSync(path.join(config.output,'index.html'),'utf8'),index);assert.ok(fs.readFileSync(file,'utf8').endsWith('手工内容'));
});
test('删除来源明确报告，移除节点不自动删除旧页面且影响原父级',t=>{
  const {root,config,graph}=fixture(t);build(config,graph);fs.unlinkSync(path.join(root,'source/readme.md'));const report=plan(config,graph,scan(config));assert.deepEqual(report.deleted,['app/readme.md']);assert.equal(report.missingSources[0].topic,'usage');
  graph.sourceDigest=scan(config).sourceDigest;assert.throws(()=>build(config,graph),/来源已删除/);graph.topics=graph.topics.filter(t=>t.id!=='usage');const next=build(config,graph);assert.ok(next.orphaned.includes('pages/usage.html'));assert.ok(fs.existsSync(path.join(config.output,'pages/usage.html')));
});
test('排除隐藏文件、依赖和符号链接；拒绝输出覆盖来源',t=>{
  const {root,config}=fixture(t);fs.writeFileSync(path.join(root,'source/.env'),'SECRET=not-for-docs');fs.mkdirSync(path.join(root,'source/node_modules'));fs.writeFileSync(path.join(root,'source/node_modules/a.js'),'do not scan');
  fs.mkdirSync(path.join(root,'outside'));fs.writeFileSync(path.join(root,'outside','private.txt'),'not a source');
  fs.symlinkSync(path.join(root,'outside'),path.join(root,'source','linked'),process.platform==='win32'?'junction':'dir');
  const snapshot=scan(config);assert.equal(Object.keys(snapshot.files).length,2);assert.ok(snapshot.skipped.some(s=>s.path==='app/.env'));assert.ok(snapshot.skipped.some(s=>s.reason==='symbolic-link'));
  const file=path.join(root,'bad.json');fs.writeFileSync(file,JSON.stringify({version:1,sources:[{id:'app',path:'./source'}],output:'./source'}));assert.throws(()=>loadConfig(file),/output/);
});
test('循环目录、悬空流程边、保留名和失真分支被拒绝',t=>{
  const {graph}=fixture(t);let bad=structuredClone(graph);bad.topics[0].parent='create-order';assert.throws(()=>validateGraph(bad),/循环/);
  bad=structuredClone(graph);bad.topics[1].flow.edges[0].to='missing';assert.throws(()=>validateGraph(bad),/流程边/);
  bad=structuredClone(graph);bad.topics[1].id='index';assert.throws(()=>validateGraph(bad),/保留/);
  bad=structuredClone(graph);bad.topics[1].flow.edges=bad.topics[1].flow.edges.filter(e=>e.label!=='否');assert.throws(()=>validateGraph(bad),/出口/);
});
test('素材文字不会变成执行脚本，页面只引用本地资源',t=>{
  const {config,graph}=fixture(t);graph.topics[1].summary='<script>alert(1)</script>';build(config,graph);
  const page=fs.readFileSync(path.join(config.output,'pages/create-order.html'),'utf8');assert.ok(page.includes('&lt;script&gt;'));assert.ok(!page.includes('<script>alert'));assert.ok(!/src="https?:/.test(page));
});
test('dependsOn 传播、父目录变更和行号边界',t=>{
  const {root,config,graph}=fixture(t);graph.topics[2].dependsOn=['create-order'];build(config,graph);fs.appendFileSync(path.join(root,'source/orders.js'),'// update\n');assert.ok(plan(config,graph,scan(config)).affectedTopics.includes('usage'));
  graph.sourceDigest=scan(config).sourceDigest;graph.topics[1].sources[0].lines=[1,999];assert.throws(()=>build(config,graph),/行号/);
  graph.topics[1].sources[0].lines=[1,4];graph.topics[1].parent=null;assert.ok(plan(config,graph,scan(config)).affectedTopics.includes('overview'));
});

test('规范化系统祖先链接，但拒绝直接选择符号链接作为输出根',t=>{
  const {root}=fixture(t);const alias=path.join(root,'alias');fs.symlinkSync(root,alias,process.platform==='win32'?'junction':'dir');
  const config=loadConfig(path.join(alias,'atlas.config.json'));assert.equal(config.output,path.join(root,'html-atlas'));assert.equal(Object.keys(scan(config).files).length,2);
  const file=path.join(root,'bad-link.json');fs.writeFileSync(file,JSON.stringify({version:1,sources:[{id:'app',path:'./source'}],output:'./alias'}));assert.throws(()=>loadConfig(file),/符号链接根/);
});
