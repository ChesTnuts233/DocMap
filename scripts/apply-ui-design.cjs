const fs = require('node:fs/promises');
const path = require('node:path');
const { checkHandoff } = require('../electron/ui-design.cjs');
const { atomicWrite } = require('../electron/storage.cjs');
const { buildViews } = require('./build-views.cjs');
async function applyDesign(file, { apply = false, root = path.resolve(__dirname, '..') } = {}) {
  if (root.includes('app.asar')) throw new Error('请在源码工程中接入设计，不可覆盖运行安装包。');
  const input = JSON.parse(await fs.readFile(file, 'utf8'));
  const checked = checkHandoff(input, root);
  if (apply) {
    const htmlPath = path.join(root, checked.files.template), cssPath = path.join(root, checked.files.style);
    const originalHtml = await fs.readFile(htmlPath, 'utf8'), originalCss = await fs.readFile(cssPath, 'utf8');
    try {
      await atomicWrite(htmlPath, checked.html, true);
      await atomicWrite(cssPath, checked.css, true);
      buildViews(root);
    } catch (error) {
      await atomicWrite(htmlPath, originalHtml); await atomicWrite(cssPath, originalCss); buildViews(root); throw error;
    }
  }
  return checked.files;
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args[0] || args.slice(1).some(arg => !['--check','--apply'].includes(arg)) || (args.includes('--check') && args.includes('--apply'))) { console.error('用法：node scripts/apply-ui-design.cjs <设计包.studio-ui.json> [--check|--apply]（两者不可同时指定）'); process.exitCode = 1; }
  else applyDesign(args[0], { apply: args.includes('--apply') }).then(files => console.log('PASS ' + (args.includes('--apply') ? '已接入模板（原文件保留 .bak）' : '只读检查通过，未改源码') + '\n' + JSON.stringify(files, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { applyDesign };
