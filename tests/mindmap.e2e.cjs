const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const net = require('node:net');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {chromium} = require('playwright');
const {prepare} = require('../scripts/prepare-hub.cjs');
const run = promisify(execFile);
async function port() {const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
(async()=>{
  const hubBin=process.env.HUB_EXECUTABLE;if(!hubBin)throw Error('请设置 HUB_EXECUTABLE');
  const dir=path.resolve('.runtime-test','mindmap-'+Date.now()),canvasPort=await port(),editorPort=await port();
  await prepare(dir,{test:true,canvasPort,editorPort});
  const env={...process.env,HUB_HOME:path.join(dir,'hub-home'),HUB_NODE:process.execPath};
  const hub=async(...args)=>JSON.parse((await run(hubBin,[...args,'--json'],{env,windowsHide:true,timeout:150000,maxBuffer:4*1024*1024})).stdout);
  const invoke=(name,input={})=>hub('call',name,'--input',JSON.stringify(input));
  let browser,editorBrowser;const errors=[];
  try {
    for(const role of ['canvas','editor']){await hub('dev','validate',path.join(dir,'tools',role));await hub('dev','link',path.join(dir,'tools',role));}
    await invoke('dev.docmap.canvas.open');browser=await chromium.connectOverCDP('http://127.0.0.1:'+canvasPort);
    let page=browser.contexts()[0].pages().find(p=>p.url().endsWith('/canvas.html'));page.on('pageerror',e=>errors.push(e.message));
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await page.locator('#map button').count(),0);assert.equal(await page.evaluate(()=>typeof grapesjs),'undefined');
    const state=()=>page.evaluate(()=>window.docmap.state());
    const idle=()=>page.evaluate(()=>window.docmap.idle());
    async function context(target,label){await target.click({button:'right'});await page.getByRole('menuitem',{name:label,exact:true}).click();await idle();}
    async function name(text){await page.locator('.rename').waitFor();await page.locator('.rename').fill(text);await page.locator('.rename').press('Enter');await idle();}
    await context(page.locator('#map'),'新建主题');await name('项目构想');
    const rootId=(await state()).nodes[0].id;const card=id=>page.locator('.topic[data-id="'+id+'"]');
    await context(card(rootId),'新建子主题');await name('信息架构');
    const childId=(await state()).nodes.find(n=>n.name==='信息架构').id;
    await context(card(rootId),'新建子主题');await name('页面体验');
    const thirdId=(await state()).nodes.find(n=>n.name==='页面体验').id;
    assert.equal((await state()).nodes.filter(n=>n.parentId===rootId).length,2);
    assert.equal((await hub('status')).connected_tools.includes('dev.docmap.editor'),false);
    console.log('PASS 纯画布、右键创建父子主题，创建过程不启动 Editor');
    // 真实鼠标拖动，位置必须落盘。
    const b=await card(childId).boundingBox();await page.mouse.move(b.x+40,b.y+25);await page.mouse.down();await page.mouse.move(b.x+130,b.y-45,{steps:10});await page.mouse.up();await idle();
    const moved=(await state()).nodes.find(n=>n.id===childId);assert.notEqual(moved.y,0);
    await card(childId).click();await page.keyboard.press('Control+z');await idle();assert.notEqual((await state()).nodes.find(n=>n.id===childId).x,moved.x);
    await page.keyboard.press('Control+Shift+z');await idle();assert.equal((await state()).nodes.find(n=>n.id===childId).x,moved.x);
    // 从连接点拖到另一个主题，建立普通思维关系。
    const start=await card(childId).locator('.port').boundingBox(),end=await card(thirdId).boundingBox();
    await page.mouse.move(start.x+6,start.y+6);await page.mouse.down();await page.mouse.move(end.x+60,end.y+25,{steps:12});await page.mouse.up();await idle();assert.equal((await state()).edges.length,1);
    await context(card(rootId),'折叠 / 展开分支');assert.equal(await page.locator('.topic').count(),1);
    await context(card(rootId),'折叠 / 展开分支');assert.equal(await page.locator('.topic').count(),3);
    console.log('PASS 拖拽位置、撤销重做、连接点连线、分支折叠');
    // 落到另一个节点后成为子主题，不能重叠在父节点上。
    const from=await card(childId).boundingBox(),onto=await card(thirdId).boundingBox();
    await page.mouse.move(from.x+40,from.y+20);await page.mouse.down();await page.mouse.move(onto.x+70,onto.y+25,{steps:12});await page.mouse.up();await idle();
    const reparented=(await state()).nodes.find(n=>n.id===childId),parent=(await state()).nodes.find(n=>n.id===thirdId);
    assert.equal(reparented.parentId,thirdId);assert.ok(reparented.x>=parent.x+200);
    await page.keyboard.press('Control+z');await idle();assert.equal((await state()).nodes.find(n=>n.id===childId).parentId,rootId);
    await page.evaluate(()=>window.docmap.fit());
    const boxes=await page.locator('.topic').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
    await page.mouse.move(Math.min(...boxes.map(b=>b.x))-25,Math.min(...boxes.map(b=>b.y))-25);await page.mouse.down();await page.mouse.move(Math.max(...boxes.map(b=>b.right))+25,Math.max(...boxes.map(b=>b.bottom))+25,{steps:12});await page.mouse.up();
    assert.equal(await page.locator('.topic.selected').count(),3);
    const transform=await page.locator('#board').getAttribute('style');
    await page.keyboard.down('Space');await page.mouse.move(70,100);await page.mouse.down();await page.mouse.move(130,135,{steps:8});await page.mouse.up();await page.keyboard.up('Space');
    assert.notEqual(await page.locator('#board').getAttribute('style'),transform);
    await page.keyboard.press('Control+s');await idle();
    await page.evaluate(()=>window.docmap.fit());
    console.log('PASS 拖动调整父级并自动避让、框选、多选和空格平移');
    // 属性弹窗与真实 HUB 编辑器调用。
    await card(rootId).click();await context(card(rootId),'节点属性…');await page.locator('#node-color').selectOption('blue');await page.locator('#node-note').fill('用清晰的结构组织页面');await page.locator('#properties-form button[type=submit]').click();await idle();
    await context(card(thirdId),'打开 HTML 编辑器');await page.waitForFunction(()=>window.docmap.state().nodes.some(n=>n.pageId),null,{timeout:60000});
    editorBrowser=await chromium.connectOverCDP('http://127.0.0.1:'+editorPort);const editor=editorBrowser.contexts()[0].pages().find(p=>p.url().endsWith('/editor.html'));assert.ok(editor);
    assert.equal((await state()).nodes.length,3);assert.equal((await state()).nodes.find(n=>n.id===thirdId).pageId.length>0,true);
    console.log('PASS 节点经真实 HUB 打开独立 Editor，关联原节点且无重复节点');
    const saved=await state();await page.reload();await page.locator('body[data-ready=true]').waitFor();assert.deepEqual((await state()).nodes,saved.nodes);
    assert.deepEqual((await state()).edges,saved.edges);assert.equal((await state()).nodes.find(n=>n.id===childId).x,moved.x);
    await page.evaluate(()=>window.docmap.fit());
    await fs.mkdir('test-results/mindmap',{recursive:true});await page.screenshot({path:'test-results/mindmap/canvas-desktop.png'});
    await page.setViewportSize({width:540,height:400});await page.evaluate(()=>window.docmap.fit());await page.screenshot({path:'test-results/mindmap/canvas-compact.png'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);console.log('PASS 重载保留节点位置、颜色、备注和连线；桌面及小窗口截图完成');
    await fs.writeFile('test-results/mindmap/receipt.json',JSON.stringify({passed:true,hubHome:env.HUB_HOME,nodes:saved.nodes.length,edges:saved.edges.length,errors},null,2));
  } finally {await editorBrowser?.close().catch(()=>{});await browser?.close().catch(()=>{});await hub('stop').catch(()=>{});}
})().catch(error=>{console.error(error);process.exitCode=1;});
