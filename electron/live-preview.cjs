// 只读的本机页面镜像：HTTP 不提供文件访问、模型接口或编辑命令。
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { buildHtml } = require('./export.cjs');
const controller = fs.readFileSync(path.join(__dirname, '../renderer/live-preview-client.js'), 'utf8');
class LivePreview {
  constructor() { this.server = null; this.starting = null; this.version = 0; this.html = ''; this.signature = ''; this.active = false; }
  update(page) {
    // 评论模式只展示真实 DOM 和样式；页面脚本不进入此页面。
    const html = buildHtml({ ...page, js: '' });
    const signature = crypto.createHash('sha256').update(html).digest('hex');
    if (signature !== this.signature || !this.active) {
      this.html = html; this.signature = signature; this.version++; this.updatedAt = new Date().toISOString();
    }
    this.active = true;
    return this.info();
  }
  suspend() { if (this.active) { this.active = false; this.version++; } }
  info() { return { url: this.url || null, version: this.version, active: this.active, updatedAt: this.updatedAt || null }; }
  async start(page) {
    this.update(page);
    if (this.server?.listening) return this.info();
    if (this.starting) { await this.starting; return this.info(); }
    const token = crypto.randomBytes(24).toString('hex');
    this.base = '/' + token + '/';
    this.server = http.createServer((req, res) => this.respond(req, res));
    this.starting = new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.origin = 'http://127.0.0.1:' + this.server.address().port;
        this.url = this.origin + this.base;
        resolve();
      });
    });
    try { await this.starting; } finally { this.starting = null; }
    return this.info();
  }
  respond(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type }); res.end(body); };
    if (req.headers.host !== new URL(this.origin).host || (req.headers.origin && req.headers.origin !== this.origin)) return send(403, 'text/plain', 'Forbidden');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Read only');
    const pathname = new URL(req.url, this.origin).pathname;
    if (pathname === this.base + 'state') return send(200, 'application/json', JSON.stringify(this.info()));
    if (pathname === this.base + 'client.js') return send(200, 'text/javascript; charset=utf-8', controller);
    if (pathname !== this.base) return send(404, 'text/plain', 'Not found');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline' https: http:; img-src data: blob: https: http:; font-src data: https: http:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const end = this.html.lastIndexOf('</body>');
    const html = this.html.slice(0, end) + '<script src="' + this.base + 'client.js" data-version="' + this.version + '" data-active="' + this.active + '"></script>' + this.html.slice(end);
    send(200, 'text/html; charset=utf-8', html);
  }
  async stop() {
    if (this.starting) await this.starting.catch(() => {});
    const server = this.server; this.server = null; this.url = null; this.active = false;
    if (server?.listening) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    this.html = ''; this.signature = '';
  }
}
module.exports = { LivePreview };
