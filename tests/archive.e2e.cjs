const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {decode}=require('../electron/editorhtml.cjs');
(async()=>{
  const root=path.resolve(__dirname,'..'),run=path.join(root,'.runtime-test','archive-'+Date.now());await fs.mkdir(run,{recursive:true});
  let app,page;const errors=[];
  async function launch(){const env={...process.env,STUDIO_TEST_USER_DATA:path.join(run,'userdata')};delete env.ELECTRON_RUN_AS_NODE;app=await electron.launch({...(process.env.STUDIO_EXECUTABLE?{executablePath:process.env.STUDIO_EXECUTABLE,args:[]}:{args:[root]}),env,timeout:60000});page=await app.firstWindow();page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('body[data-ready=true]');await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0});});}
  async function stop(){if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});app=null;}}
  async function saveTo(file){await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},file);}
  async function openFrom(file){await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);await page.locator('#bundle-open').click();}
  async function list(){return(await page.evaluate(()=>window.studio.libraryList())).data;}
  async function select(id){await page.evaluate(id=>window.studioHome.focus(id),id);}
  try{
    await launch();
    const original=path.join(run,'HTML-Editor-Frontend.editorhtml');await saveTo(original);await page.locator('#bundle-frontend').click();
    await page.locator('#bundle-state').filter({hasText:'已保存'}).waitFor();
    const bytes=await fs.readFile(original),bundle=decode(bytes);assert.equal(bytes.subarray(0,2).toString(),'PK');assert.ok(bundle.nodes.length>=12);assert.equal(bundle.links.length,13);assert.ok(bundle.sources['source/renderer/app.js']);
    assert.equal((await list()).length,0);
    console.log('PASS 从真实应用导出 Editor 全部前端 ZIP 工程：'+bundle.nodes.length+' 页、'+bundle.links.length+' 条关系、完整前端源码');
    await openFrom(original);await page.locator('#bundle-state').filter({hasText:'已打开'}).waitFor();
    let nodes=await list();assert.equal(nodes.length,bundle.nodes.length);let links=(await page.evaluate(()=>window.studio.libraryLinks())).data;assert.equal(links.length,13);
    const home=nodes.find(n=>n.name.includes('节点图')||n.name.includes('首页')),workspace=nodes.find(n=>n.name.includes('工作台')),code=nodes.find(n=>n.name==='页面代码');
    assert.equal(workspace.parentId,home.id);assert.ok(links.some(l=>l.sourceId===workspace.id&&l.elementId==='back-home'&&l.targetId===home.id));
    await select(workspace.id);await page.locator('#relation-mode').click();await page.locator('.relation-edge').first().waitFor();
    await fs.mkdir(path.join(root,'test-results'),{recursive:true});const win=await app.browserWindow(page);const png=await win.evaluate(async win=>(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));assert.ok(png.length>1000);await fs.writeFile(path.join(root,'test-results/editorhtml-graph.png'),Buffer.from(png,'base64'));
    await page.locator('#relation-mode').click();await select(code.id);
    await page.locator('.home-node[data-node-id="'+code.id+'"] .home-node-open').dblclick();await page.locator('body[data-view=editor]').waitFor();
    const canvas=page.frameLocator('.gjs-frame');await canvas.locator('#code-dialog h2').click();await page.locator('#tab-properties').click();await page.locator('#prop-text').fill('我的新版代码面板');await page.locator('#properties-apply').click();
    assert.equal(await canvas.locator('#code-dialog h2').textContent(),'我的新版代码面板');
    await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();
    const edited=path.join(run,'Edited.editorhtml');await saveTo(edited);await page.locator('#bundle-save').click();await page.locator('#bundle-state').filter({hasText:edited}).waitFor();
    const saved=decode(await fs.readFile(edited));assert.equal(saved.nodes.length,bundle.nodes.length);assert.equal(saved.links.length,bundle.links.length);assert.match(saved.nodes.find(n=>n.id===code.id).html,/我的新版代码面板/);assert.deepEqual(saved.sources,bundle.sources);
    console.log('PASS 打开工程恢复层级和交互图；编辑弹窗后保存整包，HTML、编辑数据和基线源码保留');
    await openFrom(edited);await page.locator('#bundle-state').filter({hasText:'已打开'}).waitFor();nodes=await list();assert.equal(nodes.length,bundle.nodes.length*2);
    const second=nodes.find(n=>n.name==='页面代码'&&n.id!==code.id);await select(second.id);await page.locator('.home-node[data-node-id="'+second.id+'"] .home-node-open').dblclick();await page.locator('body[data-view=editor]').waitFor();
    assert.equal(await canvas.locator('#code-dialog h2').textContent(),'我的新版代码面板');await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();
    const broken=path.join(run,'broken.editorhtml');await fs.writeFile(broken,bytes.subarray(0,100));await openFrom(broken);await page.locator('#bundle-state').filter({hasText:'ZIP'}).waitFor();assert.equal((await list()).length,bundle.nodes.length*2);
    await stop();await launch();assert.equal((await list()).length,bundle.nodes.length*2);assert.equal((await page.evaluate(()=>window.studio.libraryLinks())).data.length,26);
    console.log('PASS 二次打开重映射 ID 不覆盖旧工程；损坏包无部分导入；重启保留全部节点和关系');
    await app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});dialog.showSaveDialog=async()=>({canceled:true});});await page.locator('#bundle-open').click();await page.locator('#bundle-state').filter({hasText:'取消'}).waitFor();
    assert.deepEqual(errors,[]);
    await fs.writeFile(path.join(root,'test-results/archive-artifact.json'),JSON.stringify({original,edited,pages:bundle.nodes.length,links:bundle.links.length}));
    console.log('PASS 取消操作不改工程；无页面异常；可交付前端 .editorhtml 已生成');
  }catch(error){if(page&&!page.isClosed())console.error('工程包状态：',await page.locator('#bundle-state').textContent().catch(()=>''),'页面异常',errors);throw error;}finally{await stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
