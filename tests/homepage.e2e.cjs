const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
  const root=path.resolve(__dirname,'..'),run=path.join(root,'.runtime-test','homepage-'+Date.now());await fs.mkdir(run,{recursive:true});
  const env={...process.env,STUDIO_TEST_USER_DATA:path.join(run,'userdata')};delete env.ELECTRON_RUN_AS_NODE;let app,page;const errors=[];
  async function launch(){app=await electron.launch({...(process.env.STUDIO_EXECUTABLE?{executablePath:process.env.STUDIO_EXECUTABLE,args:[]}:{args:[root]}),env,timeout:60000});page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('body[data-ready=true][data-view=home]');}
  async function choice(response){await app.evaluate(({dialog},response)=>{dialog.showMessageBox=async()=>({response});},response);}
  async function stop(){if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});app=null;}}
  async function list(){return (await page.evaluate(()=>window.studio.libraryList())).data;}
  async function create(name,child=false){await page.locator(child?'#home-new-child':'#home-new').click();await page.locator('#home-name').fill(name);await page.locator('#home-name-form button[type=submit]').click();await page.locator('body[data-view=editor]').waitFor();assert.equal(await page.locator('#project-name').inputValue(),name);}
  async function home(){await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();}
  async function select(id){await page.locator('.home-node[data-node-id="'+id+'"] .home-node-footer button').first().click();}
  try{
    await launch();await choice(2);assert.equal(await page.locator('#home-empty').isVisible(),true);
    await create('产品首页');let nodes=await list();assert.equal(nodes.length,1);const parent=nodes[0];assert.ok(await fs.stat(parent.path));
    await page.locator('#project-name').fill('产品首页已编辑');await page.locator('#project-name').press('Tab');await page.locator('#back-home').click();await page.waitForTimeout(250);assert.equal(await page.locator('body').getAttribute('data-view'),'editor');
    await choice(0);await home();nodes=await list();assert.equal(nodes[0].name,'产品首页已编辑');assert.equal(JSON.parse(await fs.readFile(parent.path,'utf8')).name,'产品首页已编辑');
    await select(parent.id);await create('业务流程',true);await home();nodes=await list();const child=nodes.find(n=>n.name==='业务流程');assert.equal(child.parentId,parent.id);
    await select(child.id);await page.locator('#home-parent').selectOption('');await page.waitForFunction(async id=>(await window.studio.libraryList()).data.find(n=>n.id===id).parentId===null,child.id);
    await page.locator('#home-parent').selectOption(parent.id);await page.waitForFunction(async ids=>(await window.studio.libraryList()).data.find(n=>n.id===ids[0]).parentId===ids[1],[child.id,parent.id]);
    await page.locator('#home-rename').click();await page.locator('#home-name').fill('流程说明');await page.locator('#home-name-form button[type=submit]').click();await page.locator('.home-node-open strong').filter({hasText:'流程说明'}).waitFor();
    console.log('PASS 首页创建页面、保存/取消返回、父子层级调整、节点重命名与真实工程持久化');
    await page.locator('.home-node[data-node-id="'+parent.id+'"] .home-node-footer button').last().click();assert.equal(await page.locator('.home-node[data-node-id="'+child.id+'"]').count(),0);
    await page.locator('#home-search').fill('流程说明');await page.locator('#home-search-results button').click();assert.equal(await page.locator('.home-node[data-node-id="'+child.id+'"]').isVisible(),true);
    const zoom=await page.locator('#home-zoom-label').textContent();await page.locator('#home-zoom-in').click();assert.notEqual(await page.locator('#home-zoom-label').textContent(),zoom);await page.locator('#home-fit').click();
    await page.locator('.home-node[data-node-id="'+child.id+'"] .home-node-open').dblclick();await page.locator('body[data-view=editor]').waitFor();assert.equal(await page.locator('#project-name').inputValue(),'业务流程');await home();
    console.log('PASS 导图折叠、搜索定位并展开、缩放、双击节点进入编辑器');
    const imported=path.join(run,'source.html');await fs.writeFile(imported,'<html><head><title>导入页面</title><style>h1{color:rgb(90,40,20)}</style></head><body><h1 id="imported">导入内容</h1></body></html>');
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},imported);
    await page.locator('#home-import').click();await page.locator('#report-dialog').waitFor();assert.equal(await page.frameLocator('.gjs-frame').locator('#imported').textContent(),'导入内容');assert.equal(await page.frameLocator('.gjs-frame').locator('#imported').evaluate(el=>getComputedStyle(el).color),'rgb(90, 40, 20)');await page.locator('[data-close=report-dialog]').click();await home();
    assert.equal((await list()).length,3);await stop();await launch();assert.equal(await page.locator('.home-node').count(),3);assert.equal((await list()).find(n=>n.id===child.id).parentId,parent.id);
    await fs.mkdir(path.join(root,'test-results'),{recursive:true});const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));await fs.writeFile(path.join(root,'test-results/homepage.png'),Buffer.from(png,'base64'));
    console.log('PASS HTML 导入后自动建节点、样式保留、重启后页面和层级恢复');
    await select(parent.id);await choice(1);await page.locator('#home-remove').click();await page.waitForFunction(async()=> (await window.studio.libraryList()).data.length===2);assert.ok(await fs.stat(parent.path));assert.equal((await list()).find(n=>n.id===child.id).parentId,null);
    await fs.rename(child.path,child.path+'.moved');await stop();await launch();assert.equal((await list()).find(n=>n.id===child.id).missing,true);await page.locator('.home-node[data-node-id="'+child.id+'"] .home-node-open').dblclick();await page.locator('#home-status').filter({hasText:'移动或删除'}).waitFor();assert.equal(await page.locator('body').getAttribute('data-view'),'home');assert.deepEqual(errors,[]);
    console.log('PASS 移除节点不删除文件、子页面提升、缺失文件提示、无页面异常');
  }catch(error){if(page&&!page.isClosed())console.error('首页状态：',await page.locator('#home-status').textContent().catch(()=>''));throw error;}finally{await stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
