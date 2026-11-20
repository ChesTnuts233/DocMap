const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { runAI, normalizeEndpoint } = require('../electron/ai.cjs');
const { validateResult, parseJson } = require('../electron/protocol.cjs');
const { buildHtml } = require('../electron/export.cjs');
const request = { mode: 'selection', prompt: '圆角 24px，添加阴影', selection: [{ id: 'one' }, { id: 'two' }] };

test('多选演示修改全部目标并明确标注演示', async () => {
  const result = await runAI({ demo: true }, request);
  assert.deepEqual(result.updates.map(item => item.id), ['one', 'two']);
  assert.equal(result.updates[1].styles['border-radius'], '24px');
  assert.match(result.summary, /未调用 AI/);
});
test('拒绝越界目标、重复目标和事件属性', () => {
  assert.throws(() => validateResult({ updates: [{ id: 'other', text: 'x' }] }, request), /未选中/);
  assert.throws(() => validateResult({ updates: [{ id: 'one', text: 'x' }, { id: 'one', text: 'y' }] }, request), /重复/);
  assert.throws(() => validateResult({ updates: [{ id: 'one', attributes: { onclick: 'alert(1)' } }] }, request), /属性/);
  assert.throws(() => validateResult({ updates: [{ id: 'one', attributes: { href: 'javascript:alert(1)' } }] }, request), /不受支持/);
});
test('兼容完整 URL 与 Base URL，不允许非 HTTP 协议', () => {
  assert.equal(normalizeEndpoint('http://localhost:11434/v1'), 'http://localhost:11434/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://example.com'), 'https://example.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://example.com/api/chat/completions'), 'https://example.com/api/chat/completions');
  assert.throws(() => normalizeEndpoint('file:///etc/passwd'), /HTTP/);
});
test('解析 JSON 围栏并拒绝损坏输出', () => {
  const fence = String.fromCharCode(96).repeat(3);
  assert.deepEqual(parseJson(fence + 'json\n{"updates":[]}\n' + fence), { updates: [] });
  assert.throws(() => parseJson('not json'), /有效 JSON/);
});
test('HTML 导出包含样式与交互，脚本结束标签不会逃逸', () => {
  const html = buildHtml({ html: '<h1>你好</h1>', css: 'h1{color:red}', js: 'const text="</script>";' });
  assert.match(html, /<!doctype html>/);
  assert.match(html, /h1\{color:red\}/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
  assert.ok(!html.includes('electron'));
});
test('使用自定义地址、模型与 Bearer Key 完成真实 HTTP 请求', async t => {
  let received;
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    received = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body) };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: '模拟服务响应', updates: [{ id: 'one', text: '改好了' }] }) } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const result = await runAI({ demo: false, endpoint: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'custom-model', apiKey: 'test-only-key' }, request);
  assert.equal(received.url, '/v1/chat/completions');
  assert.equal(received.auth, 'Bearer test-only-key');
  assert.equal(received.body.model, 'custom-model');
  assert.equal(received.body.messages[0].role, 'system');
  assert.equal(result.updates[0].text, '改好了');
});
test('接口认证错误不回显密钥或上游敏感响应', async t => {
  const server = http.createServer((req, res) => { res.writeHead(401); res.end('test-only-secret'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  await assert.rejects(() => runAI({ endpoint: 'http://127.0.0.1:' + server.address().port, model: 'x', apiKey: 'test-only-secret' }, request), error => error.message.includes('401') && !error.message.includes('test-only-secret'));
});
test('取消模型请求不返回可应用的补丁', async t => {
  const server = http.createServer(() => {});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const controller = new AbortController();
  const pending = runAI({ endpoint: 'http://127.0.0.1:' + server.address().port, model: 'x' }, request, controller.signal);
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(pending, /已取消/);
});
