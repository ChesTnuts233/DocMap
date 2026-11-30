const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { LivePreview } = require('../electron/live-preview.cjs');
const page = { name: '评论页', html: '<button id="target" onclick="alert(1)">按钮</button><script>alert(2)</script>', css: 'button{color:red}button:after{content:"</body>"}', js: 'alert(3)' };
test('实时预览保留 DOM/样式，剥离脚本；版本去重、首页暂停与恢复、停止使地址失效', async () => {
  const preview = new LivePreview();
  try {
    const first = await preview.start(page), response = await fetch(first.url), html = await response.text();
    assert.equal(response.status, 200); assert.match(html, /id="target"/); assert.match(html, /color:red/);
    assert.doesNotMatch(html, /alert|onclick/); assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.ok(html.indexOf('client.js') > html.lastIndexOf('</style>'));
    assert.equal(preview.update(page).version, first.version);
    assert.ok(preview.update({ ...page, html: '<h1>已更新</h1>' }).version > first.version);
    preview.suspend(); assert.equal((await (await fetch(first.url + 'state')).json()).active, false);
    assert.equal(preview.update(page).active, true);
    await preview.stop(); await assert.rejects(fetch(first.url));
  } finally { await preview.stop(); }
});
test('预览 HTTP 只读，拒绝跨站请求、未知路径与错误 Host；并发启动复用同一服务', async () => {
  const preview = new LivePreview();
  try {
    const [a, b] = await Promise.all([preview.start(page), preview.start(page)]); assert.equal(a.url, b.url);
    assert.equal((await fetch(a.url, { method: 'POST', body: 'mutate' })).status, 405);
    assert.equal((await fetch(a.url, { headers: { Origin: 'https://example.com' } })).status, 403);
    assert.equal((await fetch(new URL('/electron/main.cjs', a.url))).status, 404);
    const status = await new Promise((resolve, reject) => { const req = http.get(a.url, { headers: { Host: 'example.com' } }, res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); });
    assert.equal(status, 403);
    const old = a.url; await preview.stop(); assert.notEqual((await preview.start(page)).url, old);
  } finally { await preview.stop(); }
});
