const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildPlan, packagedExecutable, kanbanBuildConfig } = require('../scripts/build-plan.cjs');
const { menuTemplate, kanbanMenuTemplate } = require('../electron/menu.cjs');
test('构建区分 Apple Silicon、Intel 与 Windows，不复用错误架构', () => {
  assert.deepEqual(buildPlan(['--mac'], 'darwin', 'arm64'), { platform: 'darwin', archs: ['arm64'], formats: ['dmg', 'zip'] });
  assert.deepEqual(buildPlan(['--kanban', '--mac'], 'darwin', 'arm64'), { platform: 'darwin', archs: ['arm64'], formats: ['dmg', 'zip'], target: 'kanban' });
  assert.deepEqual(buildPlan(['--mac', '--all'], 'darwin', 'arm64').archs, ['arm64', 'x64']);
  assert.deepEqual(buildPlan(['--mac', '--x64'], 'darwin', 'arm64').archs, ['x64']);
  assert.deepEqual(buildPlan(['--win'], 'win32', 'x64').archs, ['x64']);
  assert.throws(() => buildPlan(['--win', '--arm64']), /Windows/);
  assert.throws(() => buildPlan(['--mac', '--win']), /参数/);
  assert.throws(() => buildPlan(['--mac', '--all', '--x64']), /架构/);
  assert.equal(packagedExecutable('/source', 'darwin', 'arm64'), path.join('/source/release/mac-arm64/HTML Studio.app/Contents/MacOS/HTML Studio'));
  assert.equal(packagedExecutable('/source', 'darwin', 'x64'), path.join('/source/release/mac/HTML Studio.app/Contents/MacOS/HTML Studio'));
  assert.equal(packagedExecutable('/source', 'darwin', 'arm64', 'kanban'), path.join('/source/release/kanban/mac-arm64/Kanban.app/Contents/MacOS/Kanban'));
  assert.equal(packagedExecutable('/source', 'win32', 'x64', 'kanban'), path.join('/source/release/kanban/win-unpacked/Kanban.exe'));
  assert.equal(kanbanBuildConfig().productName, 'Kanban');
  assert.equal(kanbanBuildConfig().extraMetadata.main, 'electron/kanban-main.cjs');
});
test('Mac 原生菜单保留文字剪贴板，工程历史及保存使用编辑器命令', () => {
  const sent = []; const template = menuTemplate('darwin', action => sent.push(action));
  const items = template.flatMap(menu => menu.submenu || []);
  for (const role of ['copy', 'cut', 'paste', 'selectAll', 'quit', 'close']) assert.ok(items.some(item => item.role === role));
  for (const id of ['undo', 'redo', 'save-project', 'save-as']) items.find(item => item.id === id).click();
  assert.deepEqual(sent, ['undo', 'redo', 'save-project', 'save-as']);
  assert.equal(menuTemplate('win32', () => {}), null);
  const kanbanSent = []; const kanbanItems = kanbanMenuTemplate('darwin', action => kanbanSent.push(action)).flatMap(menu => menu.submenu || []);
  for (const role of ['copy', 'cut', 'paste', 'quit']) assert.ok(kanbanItems.some(item => item.role === role));
  for (const id of ['undo', 'redo', 'select-all']) kanbanItems.find(item => item.id === id).click();
  assert.deepEqual(kanbanSent, ['undo', 'redo', 'select-all']);
  assert.equal(kanbanMenuTemplate('win32', () => {}), null);
});
test('Mac 图标具有可解析的 ICNS 容器和 1024 像素图层', () => {
  const icon = fs.readFileSync(path.join(__dirname, '../assets/icon.icns'));
  assert.equal(icon.toString('ascii', 0, 4), 'icns'); assert.equal(icon.readUInt32BE(4), icon.length);
  let offset = 8, retina = false;
  while (offset < icon.length) {
    const length = icon.readUInt32BE(offset + 4); assert.ok(length > 8 && offset + length <= icon.length);
    if (icon.toString('ascii', offset, offset + 4) === 'ic10') { assert.equal(icon.readUInt32BE(offset + 24), 1024); retina = true; }
    offset += length;
  }
  assert.equal(offset, icon.length); assert.ok(retina);
});
