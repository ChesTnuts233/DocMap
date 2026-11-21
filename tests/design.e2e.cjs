const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path');
const { applyDesign } = require('../scripts/apply-ui-design.cjs');
(async () => {
  const root = path.resolve(__dirname,'..'), run = path.join(root,'.runtime-test','design-'+Date.now());
  await fs.mkdir(run,{recursive:true});
  let app,page; const errors=[];
  async function launch(appRoot=root, packaged=true) {
    const env={...process.env,STUDIO_TEST_USER_DATA:path.join(run,appRoot===root?'userdata':'candidate-userdata')};delete env.ELECTRON_RUN_AS_NODE;
    app=await electron.launch({...(packaged&&process.env.STUDIO_EXECUTABLE?{executablePath:process.env.STUDIO_EXECUTABLE,args:[]}:{args:[appRoot]}),env,timeout:60000});
    page=await app.firstWindow();page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForSelector('body[data-ready=true]');
    await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0});});
  }
  async function stop(){if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});app=null;}}
  async function capture(file){const win=await app.browserWindow(page);const png=await win.evaluate(async win=>(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));assert.ok(png.length>1000);await fs.writeFile(file,Buffer.from(png,'base64'));}
  async function openDesign(screen) {
    await page.locator('#home-design').click();await page.locator('[data-design-screen='+screen+']').click();
    await page.locator('#design-bar').waitFor();
  }
  async function code() {await page.locator('#code-open').click();return await page.locator('#code-html').inputValue();}
  async function home() {await page.locator('#back-home').click();await page.locator('body[data-view=home]').waitFor();}
  try {
    await launch();await openDesign('workspace');
    const canvas=page.frameLocator('.gjs-frame');
    await canvas.locator('#editor[data-ui-slot=canvas]').waitFor();
    assert.equal(await canvas.locator('iframe').count(),0);
    assert.ok(await canvas.locator('#editor').evaluate(el=>getComputedStyle(el,'::before').content.includes('动态插槽')), JSON.stringify(await canvas.locator('#editor').evaluate(el=>({body:el.ownerDocument.body.outerHTML.slice(0,400),styles:el.ownerDocument.head.innerHTML.slice(-1600)}))));
    await page.locator('#design-check').click();assert.match(await page.locator('#status').textContent(),/检查通过/);
    console.log('PASS 真实工作台模板可编辑；画布是空动态插槽，无嵌套引擎');
    const original=await code();
    await page.locator('#code-html').fill(original.replace('id="editor"','id="missing-canvas"'));
    await page.locator('#code-apply').click();await page.locator('#code-error').filter({hasText:'契约检查失败'}).waitFor();
    assert.equal(await canvas.locator('#editor').count(),1);
    await page.locator('#code-html').fill(original.replace('HTML Studio','HTML Studio NEXT'));
    await page.locator('[data-code-tab=css]').click();await page.locator('#code-css').fill('.brand strong { color: rgb(120, 55, 180); letter-spacing: 2px; }');
    await page.locator('#code-apply').click();await page.locator('#code-dialog').waitFor({state:'hidden'});
    assert.match(await canvas.locator('.brand strong').textContent(),/NEXT/);
    assert.equal(await canvas.locator('.brand strong').evaluate(el=>getComputedStyle(el).color),'rgb(120, 55, 180)');
    await page.locator('#undo').click();assert.doesNotMatch(await canvas.locator('.brand strong').textContent(),/NEXT/);
    await page.locator('#redo').click();assert.match(await canvas.locator('.brand strong').textContent(),/NEXT/);
    // 用真实 AI 处理入口的离线演示分支验证插槽内容保护。
    await canvas.locator('#editor').click({position:{x:15,y:15}});
    await page.locator('#prompt').fill('文字改为“覆盖画布”');await page.locator('#apply').click();await page.locator('#review-apply').waitFor();await page.locator('#review-apply').click();
    assert.match(await page.locator('#status').textContent(),/插槽/);assert.equal((await canvas.locator('#editor').textContent()).trim(),'');
    await canvas.locator('.brand strong').click();await page.locator('#prompt').fill('字号 23px');await page.locator('#apply').click();await page.locator('#review-apply').waitFor();await page.locator('#review-apply').click();
    assert.equal(await canvas.locator('.brand strong').evaluate(el=>getComputedStyle(el).fontSize),'23px');
    await fs.mkdir(path.join(root,'test-results'),{recursive:true});await capture(path.join(root,'test-results/design-workspace.png'));
    // 父容器删除也必须回滚，不能间接丢掉插槽和绑定。
    await canvas.locator('.brand strong').click();await page.locator('#delete-element').click();
    assert.equal(await canvas.locator('.brand strong').count(),1);
    await page.locator('#save-project').click();await home();
    const nodes=(await page.evaluate(()=>window.studio.libraryList())).data;const workspace=nodes.find(n=>n.name.includes('工作台'));
    const saved=JSON.parse(await fs.readFile(workspace.path,'utf8'));assert.equal(saved.uiDesign.screenId,'workspace');
    await page.locator('.home-node[data-node-id="'+workspace.id+'"] .home-node-open').dblclick();await page.locator('#design-bar').waitFor();
    assert.match(await canvas.locator('.brand strong').textContent(),/NEXT/);
    console.log('PASS 契约破坏回滚、AI 演示保护插槽与修改样式、撤销重做、保存与节点重开保留来源');
    const handoff=path.join(run,'workspace.studio-ui.json');
    await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},handoff);
    await page.locator('#design-handoff').click();await page.locator('#report-dialog').waitFor();await page.locator('[data-close=report-dialog]').click();
    const pkg=JSON.parse(await fs.readFile(handoff,'utf8'));assert.equal(pkg.format,'html-studio-ui-v1');assert.match(pkg.html,/HTML Studio NEXT/);assert.match(pkg.previewHtml,/动态插槽/);
    assert.ok(!pkg.css.includes('动态插槽'));
    assert.doesNotMatch(pkg.html, /<body/);
    const standalone=path.join(run,'design-preview.html');await fs.writeFile(standalone,pkg.previewHtml);
    const [preview]=await Promise.all([app.waitForEvent('window'),page.locator('#preview').click()]);
    await preview.waitForLoadState('domcontentloaded');
    assert.match(await preview.locator('.brand strong').textContent(),/NEXT/);
    assert.equal(await preview.locator('#editor').evaluate(el=>getComputedStyle(el,'::before').content.includes('动态插槽')),true);
    assert.equal(await preview.evaluate(()=>typeof window.studio),'undefined');
    await preview.close();
    console.log('PASS 导出单个设计包，包含候选 HTML/CSS、独立预览和源码指纹；隔离预览无编辑器权限');
    await home();
    for (const screen of ['home','settings']) {
      await openDesign(screen);await page.locator('#design-check').click();assert.match(await page.locator('#status').textContent(),/检查通过/);
      if(screen==='settings') {await canvas.locator('#settings-dialog').waitFor();assert.equal(await canvas.locator('#api-key').inputValue(),'');}
      else await canvas.locator('#home').waitFor();
      await page.locator('#save-project').click();await home();
    }
    await stop();await launch();assert.equal(await page.locator('.home-node').count(),3);await stop();
    console.log('PASS 首页与设置设计模板、无真实密钥、重启恢复三个设计节点');
    const candidate=path.join(run,'candidate');await fs.mkdir(candidate,{recursive:true});
    for(const dir of ['renderer','electron','assets'])await fs.cp(path.join(root,dir),path.join(candidate,dir),{recursive:true});
    await fs.copyFile(path.join(root,'package.json'),path.join(candidate,'package.json'));
    await fs.symlink(path.join(root,'node_modules'),path.join(candidate,'node_modules'),'junction');
    await applyDesign(handoff,{root:candidate});await applyDesign(handoff,{root:candidate,apply:true});
    await launch(candidate,false);await page.locator('#home-demo').click();await page.locator('body[data-view=editor]').waitFor();
    assert.match(await page.locator('.brand strong').textContent(),/NEXT/);
    assert.equal(await page.locator('.brand strong').evaluate(el=>getComputedStyle(el).color),'rgb(120, 55, 180)');
    await page.frameLocator('.gjs-frame').locator('h1').first().click();assert.match(await page.locator('#selection-count').textContent(),/1/);
    assert.equal(await page.locator('.gjs-frame').count(),1);
    await fs.mkdir(path.join(root,'test-results'),{recursive:true});await capture(path.join(root,'test-results/design-candidate.png'));
    assert.deepEqual(errors,[]);
    console.log('PASS 隔离源码接入设计包后真实 Editor 启动，新外观与原画布点选同时生效');
  } catch(error) {
    if(page&&!page.isClosed())console.error('设计状态：',await page.locator('#status').textContent().catch(()=>''),'入口：',await page.locator('#design-error').textContent().catch(()=>''),'页面异常：',errors);
    throw error;
  } finally {await stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
