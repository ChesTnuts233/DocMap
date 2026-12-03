const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { atomicWrite } = require('./storage.cjs');
function installEditorTool({ channel, handle, getWindow }) {
  const pending = new Map();
  let activeInvocation = null;
  async function checkCancelled(invocationId = activeInvocation) {
    if (invocationId && (invocationId !== activeInvocation || await channel.call('cancelled', invocationId, 5000))) throw new Error('打开操作已取消');
  }
  function request(method, input, invocationId) {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('编辑器没有及时响应')); }, 120000);
      pending.set(id, { resolve, reject, timer });
      getWindow().webContents.send('tool:request', { id, method, input, invocationId });
    });
  }
  handle('tool:reply', message => {
    const item = pending.get(message.id); if (!item) return false;
    pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error)) : item.resolve(message.value);
    return true;
  });
  handle('tool:ready', () => channel.call('ready', {}));
  handle('tool:cancelled', () => checkCancelled());
  handle('tool:canvas', () => channel.call('invoke', { capability: 'dev.docmap.canvas.open', input: {} }));
  channel.handle('open', async ({ input, invocationId }) => {
    if (activeInvocation) throw new Error('已有页面打开操作进行中');
    activeInvocation = invocationId;
    try {
      await checkCancelled(); const win = getWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus();
      return await request('open', input, invocationId);
    } finally { activeInvocation = null; }
  });
  channel.handle('render', async ({ input, invocationId }) => {
    const directory = await fs.realpath(process.env.STUDIO_EXCHANGE);
    const file = await fs.realpath(input.jobPath);
    if (path.dirname(file) !== directory || !file.endsWith('.job.json')) throw new Error('快照任务不在本机交换目录中');
    if ((await fs.stat(file)).size > 64 * 1024 * 1024) throw new Error('快照任务超过 64 MB');
    const job = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(job.items) || job.items.length > 200) throw new Error('快照任务页面数量无效');
    const result = await request('render', job);
    if (await channel.call('cancelled', invocationId, 5000)) throw new Error('页面快照已取消');
    const resultPath = file + '.result.json'; await atomicWrite(resultPath, JSON.stringify(result));
    return { resultPath };
  });
  // 通道断开只显示提示；HUB 的显式 stop 仍可按自身生命周期策略终止进程树。
  process.on('disconnect', () => { getWindow()?.webContents.send('tool:disconnected'); });
  return { checkCancelled };
}
module.exports = { installEditorTool };
