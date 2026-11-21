const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {PageLibrary}=require('../electron/library.cjs');
(async()=>{
  const root=path.resolve(__dirname,'..'),run=path.join(root,'.runtime-test','interaction-'+Date.now()),userData=path.join(run,'userdata');
  const lib=new PageLibrary(userData);
  const project=(name,html,js='')=>({format:'html-studio-v2',name,data:{pages:[{component:{tagName:'body',attributes:{style:'padding:32px;font-family:sans-serif'},components:html}}],styles:[{selectors:['action'],style:{'background-color':'rgb(20, 90, 80)',color:'white',padding:'12px'}}]},js});
  const a=(await lib.create(project('产品首页','<h1>产品首页</h1><button class="action">查看详情</button><button id="help">使用帮助</button>'))).node;
  const b=(await lib.create(project('详情页面','<h1 id="detail">详情页面</h1><button id="return">返回产品</button><button id="local">页内交互</button>','document.getElementById("local").onclick=()=>document.getElementById("local").textContent="已响应";'))).node;
  const c=(await lib.create(project('使用帮助','<h1 id="help-title">使用帮助</h1>'))).node;
  let app,page,live;const errors=[];const env={...process.env,STUDIO_TEST_USER_DATA:userData};delete env.ELECTRON_RUN_AS_NODE;
  async function launch(){app=await electron.launch({...(process.env.STUDIO_EXECUTABLE?{executablePath:process.env.STUDIO_EXECUTABLE,args:[]}:{args:[root]}),env,timeout:60000});page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.locator('body[data-ready=true][data-view=home]').waitFor();}
  async function stop(){if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});app=null;}}
  async function list(){return (await page.evaluate(()=>window.studio.libraryLinks())).data;}
  async function focus(id){await page.locator('#relation-focus').selectOption(id);}
  async function connect(source,element,target,label){await focus(source);await page.locator('#relation-add').click();await page.locator('#relation-element').selectOption(element);await page.locator('#relation-label').fill(label);await page.locator('#relation-target').selectOption(target);await page.locator('#relation-save').click();await page.locator('#relation-dialog').waitFor({state:'hidden'});}
  async function preview(){const opened=app.waitForEvent('window');await page.locator('#relation-preview').click();const result=await opened;result.setDefaultTimeout(20000);result.on('pageerror',e=>errors.push(e.message));const win=await app.browserWindow(result);await win.evaluate(window=>window.showInactive());return result;}
  try{
    await launch();await page.locator('.home-node[data-node-id="'+a.id+'"] .home-node-open').dblclick();
    const button=page.frameLocator('.gjs-frame').getByRole('button',{name:'查看详情'});await button.click();await page.locator('#connect-page').click();
    await page.locator('#relation-label').fill('查看详情');await page.locator('#relation-target').selectOption(b.id);await page.locator('#relation-save').click();await page.locator('#relation-dialog').waitFor({state:'hidden'});
    const first=(await list())[0];assert.equal(first.targetId,b.id);assert.ok(first.elementId);assert.ok((await fs.readFile(a.path,'utf8')).includes(first.elementId));
    await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();
    await connect(a.id,'help',c.id,'查看帮助');await connect(b.id,'return',a.id,'返回首页');
    await focus(a.id);await page.locator('#relation-mode').click();assert.equal(await page.locator('.relation-edge').count(),2);
    await page.locator('.relation-edge[data-link-id="'+first.id+'"] text').click();await page.locator('#relation-label').fill('点击详情');await page.locator('#relation-save').click();await page.locator('#relation-dialog').waitFor({state:'hidden'});
    assert.equal((await list()).find(l=>l.id===first.id).label,'点击详情');
    console.log('PASS 编辑器选中无 ID 按钮自动绑定、保存工程，首页创建多出口和循环连接、箭头点击编辑');
    live=await preview();assert.equal(await live.frameLocator('#page-frame').locator('.action').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 90, 80)');await live.evaluate(()=>{window.testMessages=[];window.addEventListener('message',event=>window.testMessages.push({data:event.data,source:event.source===document.getElementById('page-frame').contentWindow}));});await live.frameLocator('#page-frame').getByRole('button',{name:'查看详情'}).click();await live.frameLocator('#page-frame').locator('#detail').waitFor();
    await live.frameLocator('#page-frame').locator('#local').click();assert.equal(await live.frameLocator('#page-frame').locator('#local').textContent(),'已响应');
    await live.frameLocator('#page-frame').locator('#return').click();
    await live.frameLocator('#page-frame').locator('#help').click();
    await live.frameLocator('#page-frame').locator('#help-title').waitFor();
    await live.locator('#route-back').click();await live.frameLocator('#page-frame').locator('#help').waitFor();await live.locator('#route-home').click();
    assert.equal(await live.frameLocator('#page-frame').locator('body').evaluate(()=>typeof window.studio+':'+typeof require),'undefined:undefined');
    console.log('PASS 独立交互预览：A→B→A→C、返回与起始页、原有页内脚本、页面无 Electron 接口');
    await fs.mkdir(path.join(root,'test-results'),{recursive:true});
    const exported=path.join(run,'interaction.html');await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},exported);
    await page.locator('#relation-export').click();await page.locator('#home-status').filter({hasText:'交互 HTML 已导出'}).waitFor();
    const text=await fs.readFile(exported,'utf8');assert.ok(!text.includes(userData));assert.ok(!text.includes('node_modules'));await fs.copyFile(exported,path.join(root,'test-results/interaction-demo.html'));
    const opened=app.waitForEvent('window');await app.evaluate(async({BrowserWindow},file)=>{const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await win.loadFile(file);win.showInactive();},exported);
    const standalone=await opened;standalone.on('pageerror',e=>errors.push(e.message));await standalone.frameLocator('#page-frame').getByRole('button',{name:'查看详情'}).click();await standalone.frameLocator('#page-frame').locator('#detail').waitFor();
    await standalone.setViewportSize({width:375,height:812});assert.ok(await standalone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log('PASS 导出一个 HTML 后独立加载，无工程路径或外部脚本依赖，实际点击跳转与 375px 外壳布局通过');
    const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html')).webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));await fs.writeFile(path.join(root,'test-results/interactions.png'),Buffer.from(png,'base64'));
    await stop();await launch();assert.equal((await list()).length,3);await focus(a.id);
    await page.locator('.relation-row[data-link-id="'+first.id+'"] .relation-delete').click();await page.waitForFunction(async()=> (await window.studio.libraryLinks()).data.length===2);
    await page.locator('#relation-add').click();await page.locator('#relation-element').selectOption(first.elementId);await page.locator('#relation-target').selectOption(b.id);await page.locator('#relation-label').fill('缺失元素验证');await page.locator('#relation-save').click();await page.locator('#relation-dialog').waitFor({state:'hidden'});
    const doc=JSON.parse(await fs.readFile(a.path,'utf8'));const replaceId=value=>{if(value&&typeof value==='object'){if(value.attributes?.id===first.elementId)value.attributes.id='renamed-button';for(const child of Object.values(value))replaceId(child);}};replaceId(doc.data);await fs.writeFile(a.path,JSON.stringify(doc));
    await page.locator('#relation-export').click();await page.locator('#home-status').filter({hasText:'已删除或 ID 重复'}).waitFor();
    assert.deepEqual(errors,[]);console.log('PASS 重启保留连接、删除连接、源码变化后阻止断链导出，无页面异常');
  }catch(error){console.error('界面错误',errors);if(page&&!page.isClosed())console.error('首页状态',await page.locator('#home-status').textContent());if(live&&!live.isClosed())console.error('预览状态',await live.locator('#page-name').textContent(),await live.evaluate(()=>window.testMessages),await live.frameLocator('#page-frame').locator('html').innerHTML());throw error;}finally{await stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
