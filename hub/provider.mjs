import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectFromEnvironment } from './sdk/index.mjs';
const require = createRequire(import.meta.url);
const { createChannel } = require('../electron/tool-channel.cjs');

export async function start(role, config) {
  const client = await connectFromEnvironment();
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const toolId = role === 'kanban' ? 'dev.kanban.app' : 'dev.kanban.editor';
  const allowed = role === 'kanban' ? ['dev.kanban.editor.open', 'dev.kanban.editor.render'] : ['dev.kanban.app.library', 'dev.kanban.app.open'];
  let child, channel, ready, opening = false;
  const cancelled = new Set();
  async function gui() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      const env = { ...process.env, STUDIO_TOOL_ROLE: role, STUDIO_TOOL_DATA: path.join(config.data, role), STUDIO_EXCHANGE: config.exchange };
      // 凭据停留在 provider；GUI 及页面脚本无法取得 HUB token。
      for (const key of Object.keys(env)) if (key.startsWith('HUB_') || key === 'ELECTRON_RUN_AS_NODE') delete env[key];
      if (config.test) env.STUDIO_TEST_USER_DATA = env.STUDIO_TOOL_DATA;
      const args = [path.join(root, 'electron', role === 'kanban' ? 'kanban-main.cjs' : 'main.cjs')];
      if (config.debugPort) args.unshift('--remote-debugging-port=' + config.debugPort);
      if (config.test && config.inspectPort) args.unshift('--inspect=' + config.inspectPort);
      child = spawn(config.electron, args, { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      child.stdout.on('data', bytes => process.stdout.write(bytes));
      child.stderr.on('data', bytes => process.stderr.write(bytes));
      channel = createChannel(child);
      const launchedChild = child;
      const timer = setTimeout(() => { launchedChild.kill(); reject(new Error('工具界面启动超时')); }, 40000);
      channel.handle('ready', async () => {
        try {
          // 首次就绪也走一次真实续租，验证清单的自调用权限。
          await client.invoke(toolId + '.keepalive', {}, 10000);
          clearTimeout(timer); resolve(channel); return true;
        } catch(error) { clearTimeout(timer); reject(error); launchedChild.kill(); throw error; }
      });
      channel.handle('invoke', async ({ capability, input }) => {
        if (!allowed.includes(capability)) throw new Error('不允许调用此能力');
        return (await client.invoke(capability, input, 120000)).output;
      });
      channel.handle('publish', async data => {
        if (role !== 'editor') throw new Error('不允许发布此事件');
        await client.publish('dev.kanban.editor.saved', data); return true;
      });
      channel.handle('cancelled', id => cancelled.has(id));
      child.once('error', error => { clearTimeout(timer); reject(error); if (child === launchedChild) ready = null; });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('工具窗口已关闭')); if (child === launchedChild) { ready = null; child = null; } });
    });
    try { return await ready; } catch (error) { ready = null; throw error; }
  }
  const names = role === 'kanban' ? ['open', 'library'] : ['open', 'render'];
  for (const name of names) client.capability(name, async (input, context) => {
    // 拒绝并发切页，不排队重放过时的打开意图。目录读写和快照可独立运行。
    if (name === 'open' && opening) throw new Error('正在打开页面，请等待当前操作完成');
    if (name === 'open') opening = true;
    const cancel = () => cancelled.add(context.invocationId);
    context.signal.addEventListener('abort', cancel, { once: true });
    try {
      const ipc = await gui(); context.throwIfCancelled();
      return await ipc.call(name, { input, invocationId: context.invocationId });
    } finally { opening = name === 'open' ? false : opening; context.signal.removeEventListener('abort', cancel); cancelled.delete(context.invocationId); }
  });
  // GUI 在前台打开期间定期续租，避免 HUB 的 daemon 空闲回收直接中断未保存编辑。
  client.capability('keepalive', async () => ({ alive: Boolean(child) }));
  await client.registerCapabilities();
  if (role === 'kanban') await client.subscribe('dev.kanban.editor.saved', data => { channel?.call('saved', data, 5000).catch(() => {}); });
  const heartbeat = setInterval(() => { if (child) client.invoke(toolId + '.keepalive', {}, 10000).catch(() => {}); }, 30000);
  async function stop() { clearInterval(heartbeat); if (child?.connected) child.disconnect(); await client.close(); }
  process.on('SIGTERM', () => { stop().finally(() => process.exit()); });
  process.on('SIGINT', () => { stop().finally(() => process.exit()); });
}
