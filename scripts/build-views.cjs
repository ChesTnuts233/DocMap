const fs = require('node:fs');
const path = require('node:path');
const { assert } = require('../renderer/design-contract.js');
function buildViews(root = path.resolve(__dirname, '..')) {
  const dir = path.join(root, 'renderer/views');
  const contracts = JSON.parse(fs.readFileSync(path.join(dir, 'contracts.json'), 'utf8'));
  const views = {};
  for (const name of ['workspace','home','settings','dialogs']) {
    views[name] = fs.readFileSync(path.join(dir, name + '.html'), 'utf8');
    if (contracts.screens[name]) assert(views[name], contracts.screens[name]);
  }
  assert(Object.values(views).join('\n'), { required: [], hooks: [], selectors: [], slots: [] });
  const baseCss = ['style.css','home.css','relations.css', 'views/workspace.css','views/home.css','views/settings.css'].map(file => fs.readFileSync(path.join(root, 'renderer', file), 'utf8')).join('\n');
  const output = '// 自动生成；请编辑 renderer/views 下的模板。\nconst STUDIO_VIEWS = ' + JSON.stringify(views) + ';\nconst STUDIO_CONTRACTS = ' + JSON.stringify(contracts) + ';\nconst STUDIO_VIEW_BASE_CSS = ' + JSON.stringify(baseCss) + ';\nconst STUDIO_DESIGN_PREVIEW_CSS = ' + JSON.stringify(fs.readFileSync(path.join(root, 'renderer/design-preview.css'), 'utf8')) + ';\n';
  fs.writeFileSync(path.join(root, 'renderer/view-templates.js'), output);
  return views;
}
if (require.main === module) { buildViews(); console.log('PASS 四份界面模板已构建，固定契约检查通过。'); }
module.exports = { buildViews };
