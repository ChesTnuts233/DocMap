const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs/promises');
(async () => {
  const root = path.resolve(__dirname, '..');
  const env = { ...process.env, STUDIO_TEST_USER_DATA: path.join(root, '.runtime-test', 'live-' + Date.now()) }; delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    app = await electron.launch({ ...(process.env.STUDIO_EXECUTABLE ? { executablePath: process.env.STUDIO_EXECUTABLE, args: [] } : { args: [root] }), env, timeout: 60000 });
    const page = await app.firstWindow(); page.setDefaultTimeout(20000); await page.locator('body[data-ready=true]').waitFor();
    await (await app.browserWindow(page)).evaluate(win => win.showInactive());
    await page.locator('#home-demo').click(); await page.locator('.workspace').waitFor({ state: 'visible' });
    await page.locator('.file-menu summary').click(); await page.locator('#live-preview-start').click();
    const url = await page.locator('#live-preview-url').inputValue(); assert.match(url, /^http:..127.0.0.1:/);
    await page.locator('[data-close=report-dialog]').click(); await page.locator('.file-menu summary').click();
    const previewEvent = app.waitForEvent('window');
    await app.evaluate(async ({ BrowserWindow }, url) => { const win = new BrowserWindow({ width: 1000, height: 760, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }); await win.loadURL(url); win.showInactive(); }, url);
    const preview = await previewEvent; preview.setDefaultTimeout(20000);
    await preview.locator('docmap-preview-controls').waitFor();
    assert.equal(await preview.evaluate(() => typeof window.studio), 'undefined');
    const original = await preview.locator('#demo-message').textContent(); await preview.locator('[data-action=start]').click(); assert.equal(await preview.locator('#demo-message').textContent(), original);
    const canvas = page.frameLocator('.gjs-frame');
    await canvas.locator('#demo-message').click(); await page.locator('#tab-properties').click();
    async function edit(text) { await canvas.locator('#demo-message').click(); await page.locator('#prop-text').fill(text); await page.locator('#properties-apply').click(); }
    await edit('同步修改 A'); await preview.getByText('同步修改 A', { exact: true }).waitFor();
    await page.locator('#undo').click(); await preview.getByText(original, { exact: true }).waitFor();
    console.log('PASS Editor 修改和撤销自动同步；真实 DOM 保留 ID，预览无 Electron 接口且不执行页面脚本');
    await preview.getByRole('button', { name: '暂停同步，开始评论' }).click();
    await edit('暂停期间修改 B'); await preview.getByRole('status').filter({ hasText: '有新修改' }).waitFor(); assert.equal(await preview.locator('#demo-message').textContent(), original);
    await preview.reload(); await preview.getByRole('button', { name: '恢复同步' }).waitFor();
    await edit('暂停期间修改 C'); await preview.getByRole('status').filter({ hasText: '有新修改' }).waitFor();
    assert.equal(await preview.locator('#demo-message').textContent(), '暂停期间修改 B');
    await preview.getByRole('button', { name: '恢复同步' }).click(); await preview.getByText('暂停期间修改 C', { exact: true }).waitFor();
    await preview.getByRole('button', { name: '隐藏工具条，准备截图' }).click();
    assert.equal(await preview.getByRole('button', { name: '恢复同步' }).isVisible(), false);
    await preview.keyboard.press('Escape'); await preview.getByRole('button', { name: '恢复同步' }).waitFor();
    await preview.getByRole('button', { name: '恢复同步' }).click();
    console.log('PASS 暂停保持评论画面、暂停状态跨刷新保留、恢复同步、截图隐藏与 Escape 恢复工具条');
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    await page.locator('#back-home').click(); await preview.getByRole('status').filter({ hasText: '当前在首页' }).waitFor();
    await page.locator('#home-demo').click(); await preview.getByText(original, { exact: true }).waitFor();
    await page.locator('.file-menu summary').click(); await page.locator('#live-preview-stop').click();
    await preview.getByRole('status').filter({ hasText: '连接已断开' }).waitFor(); await assert.rejects(fetch(url));
    console.log('PASS 返回首页保留最后画面，重新打开页面同步；停止后服务关闭，旧预览提示断开');
    await fs.mkdir(path.join(root, 'test-results'), { recursive: true });
    const win = await app.browserWindow(preview); await fs.writeFile(path.join(root, 'test-results/live-preview.png'), Buffer.from(await win.evaluate(async w => (await w.webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  } finally { if (app) { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); } }
})().catch(error => { console.error(error); process.exitCode = 1; });
