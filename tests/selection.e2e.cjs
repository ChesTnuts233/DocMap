const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {PageLibrary}=require('../electron/library.cjs');
(async()=>{
  const root=path.resolve(__dirname,'..'),run=path.join(root,'.runtime-test','selection-'+Date.now()),userData=path.join(run,'userdata');await fs.mkdir(run,{recursive:true});
  const library=new PageLibrary(userData);
  const html='<main id="scene" style="position:relative;height:1500px"><button id="one" style="position:absolute;left:40px;top:50px;width:90px;height:60px">按钮一</button><button id="two" style="position:absolute;left:160px;top:50px;width:90px;height:60px">按钮二</button><button id="three" style="position:absolute;left:280px;top:190px;width:90px;height:60px">按钮三</button><button id="four" style="position:absolute;left:40px;top:900px;width:90px;height:60px">滚动元素</button></main>';
  const nodes=[];for(const name of ['页面 A','页面 B','页面 C'])nodes.push((await library.create({format:'html-studio-v2',name,data:{pages:[{component:{tagName:'body',attributes:{style:'margin:0'},components:html}}]},js:'document.addEventListener("click",()=>document.body.dataset.executed="true");',activity:[]})).node);
  await library.connect({sourceId:nodes[0].id,elementId:'one',targetId:nodes[1].id,label:'打开 B'});
  let app,page;const errors=[];
  const env={...process.env,STUDIO_TEST_USER_DATA:userData};delete env.ELECTRON_RUN_AS_NODE;
  async function drag(a,b,modifier){if(modifier)await page.keyboard.down(modifier);await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:12});await page.mouse.up();if(modifier)await page.keyboard.up(modifier);}
  async function selected(){return(await page.evaluate(()=>window.studioHome.state())).selectedIds;}
  async function nodeBox(id){return page.locator('.home-node[data-node-id="'+id+'"]').boundingBox();}
  async function marqueeNodes(ids,modifier,reverse=false){const boxes=await Promise.all(ids.map(nodeBox));const a={x:Math.min(...boxes.map(b=>b.x))-12,y:Math.min(...boxes.map(b=>b.y))-10},b={x:Math.max(...boxes.map(b=>b.x+b.width))+12,y:Math.max(...boxes.map(b=>b.y+b.height))+10};await drag(reverse?b:a,reverse?a:b,modifier);}
  try{
    app=await electron.launch({...(process.env.STUDIO_EXECUTABLE?{executablePath:process.env.STUDIO_EXECUTABLE,args:[]}:{args:[root]}),env,timeout:60000});page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.locator('body[data-ready=true]').waitFor();
    const testWindow=await app.browserWindow(page);await testWindow.evaluate(win=>win.showInactive());
    const card=id=>page.locator('.home-node[data-node-id="'+id+'"] .home-node-open');
    await card(nodes[0].id).click();assert.equal(await page.locator('body').getAttribute('data-view'),'home');assert.deepEqual(await selected(),[nodes[0].id]);
    await card(nodes[1].id).click({modifiers:['ControlOrMeta']});assert.equal((await selected()).length,2);assert.equal(await page.locator('#home-selected-controls').isVisible(),false);
    await card(nodes[2].id).click();assert.deepEqual(await selected(),[nodes[2].id]);
    await marqueeNodes([nodes[0].id,nodes[1].id]);assert.equal((await selected()).length,2);
    await marqueeNodes([nodes[2].id],'Shift');assert.equal((await selected()).length,3);assert.equal(await page.locator('.studio-selection-box').count(),0);
    await page.locator('#home-zoom-out').click();await marqueeNodes([nodes[0].id,nodes[1].id],null,true);assert.equal((await selected()).length,2);
    const canvas=await page.locator('#home-canvas').boundingBox(),origin={x:canvas.x+8,y:canvas.y+10};const beforePan=await page.locator('#home-board').getAttribute('style');
    await drag(origin,{x:origin.x+40,y:origin.y+30},'Space');assert.notEqual(await page.locator('#home-board').getAttribute('style'),beforePan);assert.equal((await selected()).length,2);
    const middleBefore=await page.locator('#home-board').getAttribute('style');await page.mouse.move(origin.x,origin.y);await page.mouse.down({button:'middle'});await page.mouse.move(origin.x+15,origin.y+12,{steps:4});await page.mouse.up({button:'middle'});assert.notEqual(await page.locator('#home-board').getAttribute('style'),middleBefore);assert.equal((await selected()).length,2);
    await page.mouse.click(origin.x,origin.y);assert.equal((await selected()).length,0);
    await page.locator('#relation-mode').click();await marqueeNodes([nodes[0].id,nodes[1].id]);assert.equal((await selected()).length,2);assert.equal(await page.locator('.relation-edge').count(),1);await page.locator('#relation-mode').click();
    console.log('PASS 节点单击只选择、修饰键多选、目录/关系图缩放框选、Space/中键平移不改变选择、空白清除');
    await page.locator('#home-fit').click();await card(nodes[0].id).dblclick();await page.locator('body[data-view=editor]').waitFor();
    const frame=page.frameLocator('.gjs-frame');await frame.locator('#one').click();assert.match(await page.locator('#selection-count').textContent(),/1 个/);assert.equal(await frame.locator('body').getAttribute('data-executed'),null);
    async function frameDrag(ids,modifier,reverse=false){const boxes=await Promise.all(ids.map(id=>frame.locator('#'+id).boundingBox()));const a={x:Math.min(...boxes.map(b=>b.x))-9,y:Math.min(...boxes.map(b=>b.y))-9},b={x:Math.max(...boxes.map(b=>b.x+b.width))+9,y:Math.max(...boxes.map(b=>b.y+b.height))+9};await drag(reverse?b:a,reverse?a:b,modifier);}
    await frameDrag(['one','two']);assert.match(await page.locator('#selection-count').textContent(),/2 个/);
    await frameDrag(['three'],'Shift');assert.match(await page.locator('#selection-count').textContent(),/3 个/);
    await frameDrag(['one','two'],null,true);assert.match(await page.locator('#selection-count').textContent(),/2 个/);
    await page.locator('#tab-properties').click();await page.locator('#style-border-radius').fill('19px');await page.locator('#properties-apply').click();
    assert.equal(await frame.locator('#one').evaluate(el=>getComputedStyle(el).borderRadius),'19px');assert.equal(await frame.locator('#two').evaluate(el=>getComputedStyle(el).borderRadius),'19px');await page.locator('#undo').click();
    console.log('PASS 页面单击仅选择不执行按钮；框选和追加选择可批量修改，整批撤销');
    await page.locator('[data-device=Mobile]').click();await page.waitForFunction(()=>document.querySelector('.gjs-frame').contentWindow.innerWidth<=400);await frame.locator('#four').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await frameDrag(['four']);assert.match(await page.locator('#selected').textContent(),/滚动元素/);
    const four=await frame.locator('#four').boundingBox();await page.mouse.move(four.x-8,four.y-8);await page.mouse.down();await page.mouse.move(four.x+100,four.y+70,{steps:5});await page.keyboard.press('Escape');await page.mouse.up();assert.equal(await frame.locator('.studio-selection-box').count(),0);
    await page.locator('#code-open').click();const code=await page.locator('#code-html').inputValue();assert.doesNotMatch(code,/studio-selection-box/);await page.locator('[data-close=code-dialog]').click();
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();await card(nodes[1].id).click();await page.locator('#home-edit').click();await page.locator('body[data-view=editor]').waitFor();assert.equal(await page.locator('#project-name').inputValue(),'页面 B');
    assert.deepEqual(errors,[]);
    console.log('PASS 移动宽度与滚动后框选定位正确、Escape 清理框选、不污染 HTML；显式打开编辑仍可用');
  }catch(error){if(page&&!page.isClosed())console.error('选择状态：',await page.locator('#selection-count').textContent().catch(()=>''),await page.locator('#home-status').textContent().catch(()=>''),errors);throw error;}finally{if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});}}
})().catch(error=>{console.error(error);process.exitCode=1;});
