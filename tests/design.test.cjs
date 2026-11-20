const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const contract = require('../renderer/design-contract.js');
const design = require('../electron/ui-design.cjs');
const { validateProject } = require('../electron/storage.cjs');
const { applyDesign } = require('../scripts/apply-ui-design.cjs');
test('真实模板通过契约，设计态 dialog 能恢复运行态', () => {
  const tokenInput = contract.parse(design.source('settings').html).getElementById('max-tokens');
  assert.ok(Number(tokenInput.getAttribute('value')) >= Number(tokenInput.getAttribute('min')), '默认 token 值不能被原生表单校验拒绝');
  for (const screen of ['workspace','home','settings']) {
    const src = design.source(screen);
    assert.deepEqual(contract.validate(src.html, src.contract, { design: true }), []);
    const pkg = design.createHandoff(src);
    assert.deepEqual(contract.validate(pkg.html, src.contract), []);
    assert.match(pkg.previewHtml, /Content-Security-Policy/);
    assert.doesNotMatch(pkg.html, /data-design-open/);
    assert.doesNotMatch(design.createHandoff({...src,html:'<body data-ui-design="'+screen+'">'+src.html+'</body>'}).html, /<body/);
    if (screen === 'settings') assert.equal(contract.parse(pkg.html).querySelector('dialog').hasAttribute('open'), false);
  }
  const workspace = design.source('workspace');
  assert.throws(() => design.createHandoff({...workspace,html:workspace.html+'<b id="home-model">冲突</b>'}), /重复 ID/);
});
test('拒绝关键节点缺失、重复、改标签、插槽内容、事件和脚本', () => {
  const src = design.source('workspace');
  const changedTag = contract.parse(src.html); changedTag.getElementById('preview').outerHTML = '<a id="preview">预览</a>';
  const filledSlot = contract.parse(src.html); filledSlot.getElementById('editor').innerHTML = '<p>污染</p>';
  for (const html of [src.html.replace('id="editor"', 'id="removed"'), src.html + '<div id="editor"></div>', changedTag.body.innerHTML, filledSlot.body.innerHTML, src.html + '<script>alert(1)</script>', src.html + '<b onclick="alert(1)">x</b>', src.html + '<a href=" java&#10;script:alert(1)">x</a>']) {
    assert.ok(contract.validate(html, src.contract, { design: true }).length, html.slice(-100));
  }
});
test('界面工程保留来源且拒绝伪造类型、指纹与页面脚本', () => {
  const uiDesign = design.source('home').uiDesign;
  const project = { format:'html-studio-v2',name:'首页设计',data:{pages:[{component:''}]},js:'',uiDesign };
  assert.deepEqual(validateProject(project).uiDesign, uiDesign);
  assert.throws(() => validateProject({...project,js:'alert(1)'}));
  assert.throws(() => validateProject({...project,uiDesign:{...uiDesign,screenId:'../../main'}}));
  assert.throws(() => validateProject({...project,uiDesign:{...uiDesign,baseHashes:{}}}));
});
test('设计包限制文件映射、拒绝源码冲突；仅显式 apply 写源码并保留备份', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-design-'));
  try {
    await fs.cp(path.resolve(__dirname,'../renderer'), path.join(root,'renderer'), {recursive:true});
    await fs.copyFile(path.resolve(__dirname,'../package.json'), path.join(root,'package.json'));
    const src = design.source('workspace',root), pkg = design.createHandoff({...src,css:'.brand strong{letter-spacing:2px}'},root);
    const target = path.join(root,pkg.files.style), original = await fs.readFile(target,'utf8');
    assert.throws(() => design.checkHandoff({...pkg,files:{...pkg.files,template:'../../escape'}},root), /白名单/);
    assert.throws(() => design.checkHandoff({...pkg,uiDesign:{...pkg.uiDesign,baseHashes:{...pkg.uiDesign.baseHashes,html:'a'.repeat(64)}}},root), /冲突/);
    const file = path.join(root,'design.json');await fs.writeFile(file,JSON.stringify(pkg));
    await applyDesign(file,{root});assert.equal(await fs.readFile(target,'utf8'),original);
    await applyDesign(file,{root,apply:true});assert.equal(await fs.readFile(target,'utf8'),pkg.css);assert.equal(await fs.readFile(target+'.bak','utf8'),original);
    await assert.rejects(applyDesign(file,{root,apply:true}), /冲突/);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});
