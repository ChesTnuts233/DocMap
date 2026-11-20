const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;let app;
  try{
    app=await electron.launch({args:[path.resolve('skill-demo/viewer.cjs')],env,timeout:60000});const page=await app.firstWindow();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.locator('#search-status').filter({hasText:'点击节点'}).waitFor();assert.equal(await page.locator('.node-card>a').count(),3);
    await page.locator('#collapse-all').click();assert.equal(await page.locator('li[data-topic=usage]').isVisible(),false);
    await page.locator('#search').fill('增量');assert.equal(await page.locator('li[data-topic=incremental-sync]').isVisible(),true);assert.equal(await page.locator('li[data-topic=usage]').isVisible(),false);
    await page.locator('#search').fill('');await page.locator('#expand-all').click();assert.equal(await page.locator('li[data-topic=usage]').isVisible(),true);
    await page.setViewportSize({width:375,height:812});await page.waitForFunction(()=>innerWidth===375);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'窄屏导航无横向溢出');
    await page.locator('a[href="pages/incremental-sync.html"]').click();await page.locator('.flow').waitFor();assert.equal(await page.locator('.branch').count(),11);
    await page.locator('a[href="#flow-failed"]').first().click();assert.ok(page.url().endsWith('#flow-failed'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'窄屏流程无横向溢出');
    await page.locator('a[href="../index.html"]').click();await page.locator('#search').waitFor();
    await page.setViewportSize({width:1100,height:900});await page.waitForFunction(()=>innerWidth===1100);
    const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));
    await fs.writeFile('skill-demo/mindmap-preview.png',Buffer.from(png,'base64'));assert.deepEqual(errors,[]);
    console.log('PASS 离线导航：搜索、折叠、展开、页面跳转、11条流程边、375px布局及截图；无页面异常');
  }finally{if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});}}
})().catch(e=>{console.error(e);process.exitCode=1;});
