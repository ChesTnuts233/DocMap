(() => {
  'use strict';
  const script = document.currentScript;
  const base = new URL('.', script.src);
  const version = Number(script.dataset.version);
  const key = 'docmap-preview:' + base.pathname;
  let paused = false, hidden = false, polling = false;
  try { paused = sessionStorage.getItem(key + ':paused') === 'true'; hidden = sessionStorage.getItem(key + ':hidden') === 'true'; } catch {}
  const host = document.createElement('docmap-preview-controls');
  host.style.cssText = 'all:initial!important;position:fixed!important;right:12px!important;bottom:12px!important;z-index:2147483647!important;display:block!important;max-width:calc(100vw - 24px)!important';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<style>:host{font:13px system-ui}section{font:13px system-ui;color:#183b32;background:#fff;border:1px solid #aaa;border-radius:10px;padding:10px;box-shadow:0 3px 18px #0002;max-width:360px}p{margin:0 0 8px;line-height:1.5}div{display:flex;gap:8px;flex-wrap:wrap}button{font:inherit;cursor:pointer;padding:6px 10px;border:1px solid #aaa;border-radius:6px;background:#f4f6f4;color:#183b32}[hidden]{display:none}</style><section><p role="status"></p><div><button id="pause"></button><button id="hide">隐藏工具条，准备截图</button></div><p style="font-size:11px;margin-top:8px">评论前请暂停同步；在 Cindy 顶部点击“评论”或“截图”。Esc 显示工具条。</p></section>';
  document.documentElement.append(host);
  const status = shadow.querySelector('[role=status]'), pause = shadow.getElementById('pause');
  const setStatus = text => { status.textContent = text; };
  const refreshLabel = () => { pause.textContent = paused ? '恢复同步' : '暂停同步，开始评论'; };
  function visibility() { shadow.querySelector('section').hidden = hidden; }
  function persist(suffix, value) { try { sessionStorage.setItem(key + suffix, String(value)); } catch {} }
  function reload() {
    persist(':scroll', JSON.stringify({ x: scrollX, y: scrollY }));
    location.reload();
  }
  async function poll() {
    if (polling) return; polling = true;
    try {
      const response = await fetch(new URL('state', base), { cache: 'no-store' });
      if (!response.ok) throw new Error('offline');
      const next = await response.json();
      if (!next.active) setStatus('Editor 当前在首页；保留最后页面。');
      else if (paused) setStatus(next.version === version ? '已暂停，可评论和截图。' : 'Editor 有新修改；已暂停，当前评论画面保持不变。');
      else if (next.version !== version) reload();
      else setStatus('实时同步 · ' + document.title + ' · 只读评论预览');
    } catch { setStatus('连接已断开，保留最后画面。请在 Editor 重新启用预览并使用新地址。'); }
    finally { polling = false; }
  }
  pause.onclick = () => { paused = !paused; persist(':paused', paused); refreshLabel(); poll(); };
  shadow.getElementById('hide').onclick = () => { hidden = true; paused = true; persist(':paused', true); persist(':hidden', true); refreshLabel(); visibility(); };
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { hidden = false; persist(':hidden', false); visibility(); } });
  // 不让页面链接或表单把评论页导航走；Cindy 的原生评论监听仍可收到事件。
  document.addEventListener('click', event => { if (!event.composedPath().includes(host)) event.preventDefault(); }, true);
  document.addEventListener('submit', event => event.preventDefault(), true);
  try { const saved = JSON.parse(sessionStorage.getItem(key + ':scroll') || 'null'); if (saved) requestAnimationFrame(() => scrollTo(saved.x, saved.y)); } catch {}
  refreshLabel(); visibility(); poll(); setInterval(poll, 900);
})();
