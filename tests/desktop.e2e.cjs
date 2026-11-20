const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
(async () => {
  const root = path.resolve(__dirname, '..');
  const run = path.join(root, '.runtime-test', 'desktop-' + Date.now());
  await fs.mkdir(run, { recursive: true });
  const env = { ...process.env, STUDIO_TEST_USER_DATA: path.join(run, 'userdata') }; delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    app = await electron.launch({ ...(process.env.STUDIO_EXECUTABLE ? { executablePath: process.env.STUDIO_EXECUTABLE, args: [] } : { args: [root] }), env, timeout: 60000 });
    let page = await app.firstWindow(); page.setDefaultTimeout(20000);
    await page.waitForSelector('body[data-ready=true]');
    await page.locator('#home-demo').click();await page.locator('.workspace').waitFor({state:'visible'});
    const menuAction = action => app.evaluate(({ BrowserWindow, Menu }, action) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (process.platform === 'darwin') {
        // 隐藏测试窗口无法取得系统焦点，临时指定目标来验证真实菜单路由。
        const getFocused = BrowserWindow.getFocusedWindow;
        try { BrowserWindow.getFocusedWindow = () => window; Menu.getApplicationMenu().getMenuItemById(action).click(); }
        finally { BrowserWindow.getFocusedWindow = getFocused; }
      } else window.webContents.send('menu:action', action);
    }, action);
    const canvas = page.frameLocator('.gjs-frame');
    await canvas.locator('#card-ideas').click({ position: { x: 10, y: 10 } });
    await page.locator('#duplicate').click(); assert.equal(await canvas.locator('.feature-card').count(), 4);
    await menuAction('undo'); await page.waitForFunction(() => document.querySelector('.gjs-frame').contentDocument.querySelectorAll('.feature-card').length === 3);
    await menuAction('redo'); await page.waitForFunction(() => document.querySelector('.gjs-frame').contentDocument.querySelectorAll('.feature-card').length === 4);
    await page.locator('#prompt').fill(''); await page.locator('#prompt').pressSequentially('native text');
    await menuAction('undo'); await page.waitForFunction(() => document.querySelector('#prompt').value !== 'native text');
    assert.equal(await canvas.locator('.feature-card').count(), 4, '输入框撤销不回退工程');
    const saved = path.join(run, 'desktop.studio.json');
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); dialog.showMessageBox = async () => ({ response: 2 }); }, saved);
    await menuAction('save-project'); await page.waitForFunction(() => document.querySelector('#status').textContent.includes('编辑工程已保存'));
    assert.equal(JSON.parse(await fs.readFile(saved, 'utf8')).format, 'html-studio-v2');
    await page.locator('#project-name').fill('退出保护'); await page.locator('#project-name').press('Tab');
    await app.evaluate(({ app }) => app.quit());
    await page.waitForTimeout(400); assert.equal(app.windows().length, 1, '取消退出必须保留主窗口');
    await page.locator('#save-project').click(); await page.waitForFunction(() => !document.querySelector('#file-state').textContent.includes('未保存'));
    console.log('PASS 菜单撤销重做、输入框独立撤销、菜单保存、取消退出后继续保存');
    if (process.platform === 'darwin') {
      const closed = page.waitForEvent('close');
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await closed;
      assert.equal(app.windows().length, 0);
      const reopened = app.waitForEvent('window'); await app.evaluate(({ app }) => app.emit('activate'));
      page = await reopened; await page.waitForSelector('body[data-ready=true]');
      assert.equal((await page.evaluate(() => window.studio.getSession())).data.document.path, null, '重新打开窗口不覆盖之前工程');
      console.log('PASS macOS 关闭窗口保留进程、Dock 激活重新打开、文档状态隔离');
    } else console.log('SKIP macOS Dock 与无窗口生命周期：必须在 Mac 实机验证');
    const stopped = app.waitForEvent('close'); await app.evaluate(({ app }) => app.quit()); await stopped; app = null;
    console.log('PASS 退出应用正常结束进程');
  } finally { if (app) { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); } }
})().catch(error => { console.error(error); process.exitCode = 1; });
