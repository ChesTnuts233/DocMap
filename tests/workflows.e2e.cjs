const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');

(async () => {
  const root = path.resolve(__dirname, '..'); const run = path.join(root, '.runtime-test', 'workflows-' + Date.now());
  const output = path.join(root, 'test-results'); const fixture = path.join(run, 'fixture');
  await fs.mkdir(fixture, { recursive: true }); await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(fixture, 'pic.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="green"/></svg>');
  await fs.writeFile(path.join(fixture, 'theme.css'), 'body{font-family:Arial;padding:30px}h1{color:rgb(20,80,30)}');
  const importPath = path.join(fixture, 'index.html');
  await fs.writeFile(importPath, '<!doctype html><html><head><title>导入验收页</title><link rel="stylesheet" href="theme.css"></head><body><h1 id="heading">Imported page</h1><img id="picture" src="pic.svg"><button id="action">测试交互</button><p id="message">等待</p><script>document.addEventListener("click",e=>{if(e.target.id==="action")document.getElementById("message").textContent="交互正常"})</script></body></html>');
  const delayed = [];
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    const send = () => { if (res.destroyed) return; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: '模型响应', updates: input.selection.map(item => ({ id: item.id, styles: { 'border-radius': '19px' } })) }) } }] })); };
    if (input.prompt.includes('延迟')) delayed.push(send); else send();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, STUDIO_TEST_USER_DATA: path.join(run, 'userdata') }; delete env.ELECTRON_RUN_AS_NODE;
  let app, page, canvas; const errors = [];
  async function launch() {
    app = await electron.launch({ ...(process.env.STUDIO_EXECUTABLE ? { executablePath: process.env.STUDIO_EXECUTABLE, args: [] } : { args: [root] }), env, timeout: 60000 });
    page = await app.firstWindow(); page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForSelector('body[data-ready="true"]', { timeout: 30000 });
    if(!await page.locator('#recovery-dialog').isVisible()){await page.locator('#home-demo').click();await page.locator('.workspace').waitFor({state:'visible'});}
    canvas = page.frameLocator('.gjs-frame');
  }
  async function chooseSave(file) { await app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, file); }
  async function chooseOpen(file) { await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, file); }
  async function messageChoice(response) { await app.evaluate(({ dialog }, response) => { dialog.showMessageBox = async () => ({ response }); }, response); }
  async function menu(id) { await page.locator('.file-menu summary').click(); await page.locator(id).click(); }
  async function gracefulStop() { if (app) { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); app = null; } }
  try {
    await launch(); await messageChoice(1);
    const first = canvas.locator('#card-ideas'); const second = canvas.locator('#card-connect');
    await first.click({ position: { x: 12, y: 12 } }); await second.click({ position: { x: 12, y: 12 }, modifiers: ['ControlOrMeta'] });
    await page.locator('#tab-properties').click(); await page.locator('#style-padding').fill('36px'); await page.locator('#properties-apply').click();
    assert.equal(await first.evaluate(el => getComputedStyle(el).padding), '36px');
    assert.equal(await second.evaluate(el => getComputedStyle(el).padding), '36px');
    assert.notEqual(await canvas.locator('#card-create').evaluate(el => getComputedStyle(el).padding), '36px');
    await page.locator('#undo').click(); assert.notEqual(await first.evaluate(el => getComputedStyle(el).padding), '36px');
    await page.locator('#redo').click(); assert.equal(await first.evaluate(el => getComputedStyle(el).padding), '36px');
    await first.click({ position: { x: 12, y: 12 } }); await page.locator('#duplicate').click();
    assert.equal(await canvas.locator('.feature-card').count(), 4);
    const ids = await canvas.locator('[id]').evaluateAll(elements => elements.map(element => element.id));
    assert.equal(new Set(ids).size, ids.length, '复制后 ID 不重复');
    await page.locator('#delete-element').click(); assert.equal(await canvas.locator('.feature-card').count(), 3);
    await page.locator('#tab-ai').click(); await page.locator('#clear-selection').click();
    await page.locator('#insert-type').selectOption('heading'); await page.locator('#insert-element').click();
    const inserted = canvas.locator('h2').filter({ hasText: '新的标题' }); await inserted.waitFor();
    const insertedId = await inserted.getAttribute('id'); const newHeading = canvas.locator('[id="' + insertedId + '"]');
    await page.locator('#move-up').click(); assert.equal(await newHeading.evaluate(el => el.parentElement.firstElementChild.id), insertedId);
    await page.locator('#move-down').click(); assert.equal(await newHeading.evaluate(el => el.parentElement.lastElementChild.id), insertedId);
    await page.locator('#tab-properties').click(); await page.locator('#prop-text').fill('手工编辑标题'); await page.locator('#properties-apply').click();
    assert.equal(await newHeading.textContent(), '手工编辑标题');
    await page.locator('#node-ai').click(); await page.locator('#node-prompt').fill('字号 42px'); await page.locator('#node-submit').click();
    await page.locator('#review-apply').click(); assert.equal(await newHeading.evaluate(el => getComputedStyle(el).fontSize), '42px');
    console.log('PASS 属性批量编辑、复制 ID、删除、插入、排序、文字修改、元素旁 AI 对话');

    await page.locator('#code-open').click(); await page.locator('[data-code-tab=js]').click();
    await page.locator('#code-js').fill('const = invalid'); await page.locator('#code-apply').click();
    await page.waitForFunction(() => document.querySelector('#code-error').textContent.includes('语法错误'));
    await page.locator('#code-js').fill('document.body.dataset.codeTest="passed";'); await page.locator('#code-apply').click();
    await page.locator('#code-dialog').waitFor({ state: 'hidden' });
    await page.locator('#preview').click(); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已打开独立预览'));
    let preview = app.windows().find(window => window !== page);
    assert.equal(await preview.evaluate(() => document.body.dataset.codeTest), 'passed'); await preview.close();
    await page.locator('[data-device=Mobile]').click();
    await page.waitForFunction(() => document.querySelector('.gjs-frame').contentWindow.innerWidth <= 400);
    assert.ok(await canvas.locator('body').evaluate(el => el.ownerDocument.defaultView.innerWidth <= 400));
    await page.locator('[data-device=Tablet]').click();
    await page.waitForFunction(() => { const width = document.querySelector('.gjs-frame').contentWindow.innerWidth; return width >= 750 && width <= 780; });
    assert.ok(await canvas.locator('body').evaluate(el => el.ownerDocument.defaultView.innerWidth <= 780));
    await page.locator('[data-device=Desktop]').click();
    console.log('PASS 代码编辑语法校验、页面脚本运行、移动与平板视图');

    const projectFile = path.join(run, 'first.studio.json'); await chooseSave(projectFile);
    await page.locator('#save-project').click(); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('编辑工程已保存'));
    await newHeading.click(); await page.locator('#tab-properties').click();
    await page.locator('#prop-text').fill('未保存修改'); await page.locator('#properties-apply').click();
    await chooseOpen(importPath); await messageChoice(2); await menu('#import-html');
    assert.equal(await newHeading.textContent(), '未保存修改');
    await messageChoice(1); await menu('#import-html'); await page.locator('#report-dialog').waitFor();
    assert.equal(await canvas.locator('#heading').textContent(), 'Imported page');
    assert.match(await canvas.locator('#picture').getAttribute('src'), /^data:image/);
    assert.equal(await canvas.locator('#heading').evaluate(el => getComputedStyle(el).color), 'rgb(20, 80, 30)');
    await page.locator('[data-close=report-dialog]').click();
    await page.locator('#preview').click(); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已打开独立预览'));
    preview = app.windows().find(window => window !== page); await preview.locator('#action').click();
    assert.equal(await preview.locator('#message').textContent(), '交互正常'); await preview.close();
    const importedFile = path.join(run, 'imported.studio.json'); await chooseSave(importedFile);
    await page.locator('#save-project').click(); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('编辑工程已保存'));
    await page.locator('#project-name').fill('修改工程名'); await page.locator('#project-name').press('Tab');
    await page.locator('#save-project').click();
    await page.waitForFunction(() => !document.querySelector('#file-state').textContent.includes('未保存'));
    assert.ok(await fs.stat(importedFile + '.bak'));
    const changedOnDisk = JSON.parse(await fs.readFile(importedFile, 'utf8')); changedOnDisk.name = '外部修改'; await fs.writeFile(importedFile, JSON.stringify(changedOnDisk));
    await page.locator('#project-name').fill('编辑器修改'); await page.locator('#project-name').press('Tab');
    await page.locator('#save-project').click(); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('其他程序修改'));
    assert.equal(JSON.parse(await fs.readFile(importedFile, 'utf8')).name, '外部修改');
    const alternate = path.join(run, 'alternate.studio.json'); await chooseSave(alternate); await menu('#save-as');
    await page.waitForFunction(() => document.querySelector('#file-state').textContent.includes('alternate.studio.json'));
    console.log('PASS 未保存取消/放弃、HTML 资源导入、脚本预览、工程备份与外部冲突保护');

    await page.locator('#settings-open').click(); await page.locator('#demo-mode').uncheck();
    await page.locator('#endpoint').fill('http://127.0.0.1:' + server.address().port + '/v1');
    await page.locator('#model').fill('workflow-test-model'); await page.locator('#api-key').fill('workflow-test-only-secret');
    const canEncrypt = await page.locator('#remember-key').isEnabled(); if (canEncrypt) await page.locator('#remember-key').check();
    await page.locator('#test-connection').click(); await page.waitForFunction(() => document.querySelector('#connection-state').textContent.includes('连接成功'));
    await page.locator('#settings-close').click();
    const configText = await fs.readFile(path.join(env.STUDIO_TEST_USER_DATA, 'model-config.json'), 'utf8');
    assert.ok(!configText.includes('workflow-test-only-secret'));
    await canvas.locator('#heading').click(); await page.locator('#tab-ai').click();
    await page.locator('#prompt').fill('延迟修改'); await page.locator('#apply').click(); await page.locator('#cancel').click();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已取消'));
    assert.equal(await page.locator('#review').isVisible(), false);
    await page.locator('#prompt').fill('延迟修改'); await page.locator('#apply').click();
    await page.locator('#tab-properties').click(); await page.locator('#prop-text').fill('恢复验收标题'); await page.locator('#properties-apply').click();
    delayed.splice(0).forEach(send => send());
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('页面已发生变化'));
    assert.equal(await page.locator('#review').isVisible(), false);
    await page.waitForFunction(() => document.querySelector('#autosave-state').textContent.includes('草稿已保存'));
    await messageChoice(2); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.waitForTimeout(300); assert.equal(app.windows().length, 1, '取消关闭保留窗口');
    console.log('PASS 模型连接测试、密钥加密、请求取消、过期 AI 响应拒绝、取消关闭');

    await gracefulStop(); await launch(); await messageChoice(1);
    await page.locator('#recovery-dialog').waitFor(); await page.locator('#recovery-restore').click();
    assert.equal(await canvas.locator('#heading').textContent(), '恢复验收标题');
    const publicConfig = await page.evaluate(() => window.studio.getConfig());
    assert.equal(publicConfig.data.hasKey, canEncrypt); assert.equal('apiKey' in publicConfig.data, false);
    assert.ok((await page.locator('#recent-projects button').count()) >= 2);
    await chooseSave(path.join(run, 'recovered.studio.json')); await menu('#save-as');
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('编辑工程已保存'));
    await canvas.locator('#heading').click(); await page.locator('#tab-properties').click();
    // 隐藏窗口直接通过 Electron 截图，避免等待后台页面的绘制帧。
    const screenshot = await app.evaluate(async ({ BrowserWindow }) => {
      const image = await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
      return image.toPNG().toString('base64');
    });
    assert.ok(screenshot.length > 1000, '属性面板截图非空');
    await fs.writeFile(path.join(output, 'properties.png'), Buffer.from(screenshot, 'base64'));
    await page.locator('#tab-ai').click();
    await page.locator('#project-name').fill('关闭时保存'); await page.locator('#project-name').press('Tab');
    await messageChoice(0); const closing = app.waitForEvent('close');
    await app.evaluate(({ app }) => app.quit()); await closing;
    const finalSaved = JSON.parse(await fs.readFile(path.join(run, 'recovered.studio.json'), 'utf8'));
    assert.equal(finalSaved.name, '关闭时保存');
    assert.equal(JSON.parse(await fs.readFile(path.join(env.STUDIO_TEST_USER_DATA, 'recovery.json'), 'utf8')), null);
    app = null; assert.deepEqual(errors, []);
    console.log('PASS 重启草稿恢复、加密配置恢复、最近工程、关闭时保存、无页面异常');
  } catch (error) {
    if (errors.length) console.error('页面异常：', errors);
    if (page && !page.isClosed()) { console.error('界面状态：', await page.locator('#status').textContent().catch(() => '')); await page.screenshot({ path: path.join(output, 'workflow-failure.png') }).catch(() => {}); }
    throw error;
  } finally { await gracefulStop(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
