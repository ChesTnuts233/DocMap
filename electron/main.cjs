const { app, BrowserWindow, ipcMain, dialog, safeStorage, Menu } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { runAI, normalizeEndpoint } = require('./ai.cjs');
const { buildHtml } = require('./export.cjs');
const { buildLinkedHtml } = require('./interaction.cjs');
const { atomicWrite, validateProject, readProject, fingerprint, Store } = require('./storage.cjs');
const { importHtml } = require('./html.cjs');
const vm = require('node:vm');
const { menuTemplate } = require('./menu.cjs');
const { PageLibrary } = require('./library.cjs');
const livePreview = new (require('./live-preview.cjs').LivePreview)();
const editorTool = process.env.STUDIO_TOOL_ROLE === 'editor';
const hubChannel = editorTool ? require('./tool-channel.cjs').createChannel(process) : null;
let toolBridge;
if (editorTool) app.setPath('userData', path.resolve(process.env.STUDIO_TOOL_DATA));
const debugMode = !app.isPackaged && process.env.STUDIO_DEBUG === '1';
if (process.env.STUDIO_TEST_USER_DATA) app.setPath('userData', path.resolve(process.env.STUDIO_TEST_USER_DATA));
else if (debugMode && process.env.STUDIO_DEBUG_USER_DATA) app.setPath('userData', path.resolve(process.env.STUDIO_DEBUG_USER_DATA));
let mainWindow, store, library, activeRequest, closePending = false, forceClose = false, quitting = false, desktopReady = false;
let documentState = { id: crypto.randomUUID(), path: null, stamp: null, revision: 0 };
let config = { demo: true, endpoint: 'https://api.openai.com/v1/chat/completions', model: '', apiKey: '', rememberKey: false, timeoutSeconds: 120, maxTokens: 0 };
const indexPath = path.join(__dirname, editorTool ? '../renderer/editor.html' : '../renderer/index.html');
const previews = new Set();
let previewSessionReady = false;
function publicConfig() { const { apiKey, ...safe } = config; return { ...safe, hasKey: Boolean(apiKey), canEncrypt: safeStorage.isEncryptionAvailable() }; }
function trusted(event) { return event.sender === mainWindow?.webContents && event.senderFrame?.url === pathToFileURL(indexPath).href; }
function handle(channel, fn) { ipcMain.handle(channel, async (event, ...args) => { if (!trusted(event)) return { ok: false, error: '无权执行此操作。' }; try { return { ok: true, data: await fn(...args) }; } catch (error) { return { ok: false, error: error.message || '操作失败。' }; } }); }
function ensureDocument(id) { if (id !== documentState.id) throw new Error('工程已切换，旧操作已停止。'); }
function nextDocument(file = null, stamp = null) { documentState = { id: crypto.randomUUID(), path: file, stamp, revision: 0 }; return { ...documentState }; }
async function saveProject(payload) {
  ensureDocument(payload.docId);
  const project = validateProject(payload.project);
  const originalId = documentState.id;
  let file = documentState.path;
  if (!file || payload.saveAs) {
    const result = await dialog.showSaveDialog(mainWindow, { title: '保存编辑工程', defaultPath: file || project.name.replace(/[<>:"/\\|?*]/g, '-') + '.studio.json', filters: [{ name: 'HTML Studio 工程', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return null;
    file = result.filePath;
  } else if (await fingerprint(file) !== documentState.stamp) throw new Error('磁盘上的工程已被其他程序修改。请使用“另存为”，避免覆盖新内容。');
  ensureDocument(originalId);
  await atomicWrite(file, JSON.stringify(project, null, 2), true);
  documentState.path = file; documentState.stamp = await fingerprint(file);
  await store.recent(file, project.name);
  let registered, syncWarning;
  try { registered = await library.register(file, project.name); }
  catch (error) { if (!editorTool) throw error; syncWarning = '页面已保存到磁盘，HUB 目录同步失败：' + error.message; }
  if (editorTool && registered) hubChannel.call('publish', {nodeId:registered.id,path:file,name:project.name,stamp:documentState.stamp}).catch(() => {});
  if (payload.revision === documentState.revision) await store.write('recovery', null);
  const result = { path: file, document: { ...documentState }, recent: await store.read('recent', []), ...(syncWarning?{syncWarning}:{}) };
  mainWindow.webContents.send('document:saved', { ...result, project });
  return result;
}
async function canLeave(payload) {
  ensureDocument(payload.docId);
  if (editorTool) await toolBridge.checkCancelled(payload.toolInvocationId);
  if (!payload.dirty) return true;
  const { response } = await dialog.showMessageBox(mainWindow, { type: 'question', title: '保存当前修改？', message: '当前工程有尚未保存的修改。', detail: '自动草稿用于异常恢复；选择“不保存”将放弃当前未保存修改。', buttons: ['保存', '不保存', '取消'], defaultId: 0, cancelId: 2, noLink: true });
  if (editorTool) await toolBridge.checkCancelled(payload.toolInvocationId);
  if (response === 2) return false;
  if (response === 0) return Boolean(await saveProject(payload));
  return true;
}
async function loadConfig() {
  const saved = await store.read('model-config');
  if (!saved) return;
  try {
    config = { ...config, demo: Boolean(saved.demo), endpoint: normalizeEndpoint(saved.endpoint), model: String(saved.model || ''), timeoutSeconds: Math.max(10, Math.min(300, Number(saved.timeoutSeconds) || 120)), maxTokens: Number(saved.maxTokens) ? Math.max(256, Math.min(64000, Number(saved.maxTokens))) : 0, rememberKey: Boolean(saved.rememberKey) };
    if (saved.encryptedKey && safeStorage.isEncryptionAvailable()) config.apiKey = safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64'));
  } catch { config.apiKey = ''; config.rememberKey = false; }
}
function installHandlers() {
  if (editorTool) toolBridge = require('./editor-tool.cjs').installEditorTool({channel:hubChannel,handle,getWindow:()=>mainWindow});
  handle('live-preview:start', async payload => { ensureDocument(payload.docId); return livePreview.start(payload.page); });
  handle('live-preview:update', payload => { ensureDocument(payload.docId); return livePreview.server ? livePreview.update(payload.page) : null; });
  handle('live-preview:stop', async () => { await livePreview.stop(); return true; });
  const archive = require('./editorhtml.cjs');
  const bundleHash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  async function saveBundle(bundle) {
    const bytes=archive.encode(bundle);
    const result=await dialog.showSaveDialog(mainWindow,{title:'保存 HTML 工程包',defaultPath:bundle.name.replace(/[<>:"/\\|?*]/g,'-')+'.editorhtml',filters:[{name:'HTML 工程包',extensions:['editorhtml']}]});
    if(result.canceled||!result.filePath)return null;
    const file=result.filePath.toLowerCase().endsWith('.editorhtml')?result.filePath:result.filePath+'.editorhtml';
    await atomicWrite(file,bytes,true);return {path:file,pages:bundle.nodes.length,links:bundle.links.length};
  }
  handle('bundle:frontend',()=>require('./frontend-project.cjs').frontendProject());
  handle('bundle:frontend-export',async input=>{
    const source=require('./frontend-project.cjs').frontendProject();
    if(!Array.isArray(input?.nodes)||input.nodes.length!==source.nodes.length)throw new Error('前端页面清单不完整。');
    const nodes=source.nodes.map(node=>{const rendered=input.nodes.find(item=>item.id===node.id);if(!rendered)throw new Error('缺少前端页面。');return {...node,project:validateProject(rendered.project),page:rendered.page};});
    return saveBundle({...source,nodes});
  });
  handle('bundle:snapshot',async selectedId=>{const snapshot=await library.bundleSnapshot(selectedId);return {...snapshot,snapshotHash:bundleHash(snapshot)};});
  handle('bundle:export',async input=>{
    const snapshot=await library.bundleSnapshot(input?.selectedId);
    if(bundleHash(snapshot)!==input?.snapshotHash)throw new Error('页面或关系在打包期间发生变化，请重新保存工程包。');
    if(!Array.isArray(input.pages)||input.pages.length!==snapshot.nodes.length)throw new Error('缺少页面 HTML 快照。');
    const nodes=snapshot.nodes.map(node=>{const page=input.pages.find(page=>page.id===node.id);if(!page)throw new Error('缺少页面 HTML。');return {...node,page};});
    return saveBundle({...snapshot,nodes});
  });
  handle('bundle:import',async()=>{
    const result=await dialog.showOpenDialog(mainWindow,{title:'打开 HTML 工程包',properties:['openFile'],filters:[{name:'HTML 工程包',extensions:['editorhtml']}]});
    if(result.canceled||!result.filePaths?.[0])return null;
    const file=result.filePaths[0];if((await fs.stat(file)).size>archive.MAX_ZIP)throw new Error('工程包超过 64 MB。');
    return library.importBundle(archive.decode(await fs.readFile(file)));
  });
  handle('design:source', screenId => require('./ui-design.cjs').source(screenId));
  handle('design:export', async input => {
    const handoff = require('./ui-design.cjs').createHandoff(input);
    const result = await dialog.showSaveDialog(mainWindow, { title: '导出 Editor 界面设计包', defaultPath: 'Editor-' + handoff.uiDesign.screenId + '.studio-ui.json', filters: [{ name: 'Editor 界面设计包', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return null;
    await atomicWrite(result.filePath, JSON.stringify(handoff, null, 2));
    return result.filePath;
  });
  handle('library:list', () => library.list());
  handle('library:links', () => library.links());
  handle('library:project', async id => {
    const node=await library.find(id);
    try {return (await readProject(node.path)).project;}
    catch(error){throw new Error('无法读取“'+node.name+'”：'+error.message);}
  });
  handle('library:connect', input => library.connect(input));
  handle('library:disconnect', id => library.disconnect(id));
  handle('library:publish', async input => {
    if(!input||!Array.isArray(input.pages))throw new Error('导出页面无效。');
    const nodes=await library.list(),ids=new Set(input.pages.map(p=>p.id));
    if(input.pages.some(p=>!nodes.some(n=>n.id===p.id)))throw new Error('页面目录已变化，请重新导出。');
    const links=(await library.links()).filter(link=>ids.has(link.sourceId));
    const html=buildLinkedHtml({pages:input.pages,entryId:input.entryId,links});
    if(input.preview)return openPreview(html,'页面交互');
    const result=await dialog.showSaveDialog(mainWindow,{title:'导出关联页面（单个 HTML）',defaultPath:'交互页面.html',filters:[{name:'HTML',extensions:['html']}]});
    if(result.canceled||!result.filePath)return null;
    await atomicWrite(result.filePath,html);return result.filePath;
  });
  handle('library:rename', input => library.rename(input.id,input.name));
  handle('library:move', input => library.move(input.id,input.parentId));
  handle('library:remove', async input => {
    const node=await library.find(input.id);
    const {response}=await dialog.showMessageBox(mainWindow,{type:'question',title:'从首页移除页面？',message:'移除“'+node.name+'”？',detail:'不删除工程文件。子页面将移到上一级；与此页面有关的交互连接会一起移除。',buttons:['取消','移除'],defaultId:0,cancelId:0});
    return response===1 ? library.remove(input.id) : false;
  });
  handle('library:home', async payload => {
    if(!await canLeave(payload))return null;
    livePreview.suspend();
    if(!payload.preserveRecovery)await store.write('recovery',null);
    return {document:nextDocument(),nodes:await library.list()};
  });
  handle('library:create', async payload => {
    if(!await canLeave(payload))return null;
    const result=await library.create(payload.newProject,payload.parentId);
    await store.write('recovery',null);await store.recent(result.node.path,result.project.name);
    const recent=await store.read('recent',[]);
    if (editorTool) await toolBridge.checkCancelled(payload.toolInvocationId);
    return {project:result.project,document:nextDocument(result.node.path,result.stamp),recent};
  });
  handle('library:open', async payload => {
    if(!await canLeave(payload))return null;const node=await library.find(payload.nodeId);
    let result;try { result=await readProject(node.path); }catch(error){if(error.code==='ENOENT')throw new Error('页面文件已移动或删除。请用“打开工程”重新添加，或移除此节点。');throw error;}
    await store.recent(node.path,result.project.name);await store.write('recovery',null);
    const recent=await store.read('recent',[]);
    if (editorTool) await toolBridge.checkCancelled(payload.toolInvocationId);
    return {project:result.project,document:nextDocument(node.path,result.stamp),recent};
  });
  handle('library:import', async payload => {
    if(!await canLeave(payload))return null;const result=await dialog.showOpenDialog(mainWindow,{title:'导入 HTML 到页面目录',properties:['openFile'],filters:[{name:'HTML 页面',extensions:['html','htm']}]});
    if(result.canceled)return null;return importHtml(result.filePaths[0]);
  });
  handle('session:get', async () => ({ document: { ...documentState }, recent: await store.read('recent', []), recovery: await store.read('recovery'), version: app.getVersion() }));
  handle('config:get', () => publicConfig());
  handle('config:save', async input => {
    if (!input || typeof input.endpoint !== 'string' || typeof input.model !== 'string') throw new Error('模型配置无效。');
    const next = { demo: Boolean(input.demo), endpoint: normalizeEndpoint(input.endpoint), model: input.model.trim().slice(0, 200), apiKey: config.apiKey, rememberKey: Boolean(input.rememberKey), timeoutSeconds: Math.max(10, Math.min(300, Number(input.timeoutSeconds) || 120)), maxTokens: Number(input.maxTokens) ? Math.max(256, Math.min(64000, Number(input.maxTokens))) : 0 };
    if (typeof input.apiKey === 'string' && input.apiKey.trim()) next.apiKey = input.apiKey.trim();
    if (input.clearKey) next.apiKey = '';
    if (!next.demo && !next.model) throw new Error('请填写模型名称。');
    if (next.rememberKey && !safeStorage.isEncryptionAvailable()) throw new Error('系统加密不可用，请关闭“记住密钥”。不会使用明文存储。');
    const { apiKey, ...saved } = next;
    if (next.rememberKey && apiKey) saved.encryptedKey = safeStorage.encryptString(apiKey).toString('base64');
    await store.write('model-config', saved); config = next; return publicConfig();
  });
  handle('config:test', async () => {
    if (config.demo) throw new Error('请关闭演示模式并保存模型配置后测试。');
    const start = Date.now();
    await runAI({ ...config }, { mode: 'selection', prompt: '将目标文字改为“连接成功”，只返回对应的 JSON 修改。', selection: [{ id: 'connection-test', html: '<p>测试</p>' }] });
    return { model: config.model, milliseconds: Date.now() - start };
  });
  handle('ai:modify', async request => {
    if (activeRequest) throw new Error('已有请求进行中，请等待或取消。');
    const controller = new AbortController(); activeRequest = controller;
    try { return await runAI({ ...config }, request, controller.signal); } finally { if (activeRequest === controller) activeRequest = null; }
  });
  handle('ai:cancel', () => { activeRequest?.abort(); return true; });
  handle('project:save', saveProject);
  handle('project:new', async payload => { if (!await canLeave(payload)) return null; await store.write('recovery', null); return { document: nextDocument() }; });
  handle('project:open', async payload => {
    if (!await canLeave(payload)) return null;
    let file;
    if (payload.recentPath) {
      const recent = await store.read('recent', []);
      if (!recent.some(item => item.path === payload.recentPath)) throw new Error('工程不在最近文件列表中，请使用打开按钮。');
      file = payload.recentPath;
    } else {
      const result = await dialog.showOpenDialog(mainWindow, { title: '打开编辑工程', properties: ['openFile'], filters: [{ name: '工程或备份', extensions: ['json', 'bak'] }] });
      if (result.canceled) return null; file = result.filePaths[0];
    }
    const { project, stamp } = await readProject(file);
    await library.register(file,project.name);
    await store.recent(file, project.name); await store.write('recovery', null);
    const recent=await store.read('recent',[]);
    if (editorTool) await toolBridge.checkCancelled(payload.toolInvocationId);
    return { project, document: nextDocument(file, stamp), recent };
  });
  handle('project:autosave', async payload => {
    if (payload.docId !== documentState.id || payload.revision < documentState.revision) return null;
    const project = validateProject(payload.project); documentState.revision = payload.revision;
    if (!payload.dirty) { await store.write('recovery', null); return null; }
    await store.write('recovery', { project, sourcePath: documentState.path, sourceStamp: documentState.stamp, time: new Date().toISOString() });
    return { time: new Date().toISOString() };
  });
  handle('project:recover', async accept => {
    const recovery = await store.read('recovery');
    if (!accept) { await store.write('recovery', null); return null; }
    if (!recovery) throw new Error('没有可恢复的草稿。');
    return { project: validateProject(recovery.project), document: nextDocument(recovery.sourcePath, recovery.sourceStamp) };
  });
  ipcMain.on('document:revision', (event, payload) => { if (trusted(event) && payload?.docId === documentState.id && Number.isSafeInteger(payload.revision)) documentState.revision = Math.max(documentState.revision, payload.revision); });
  handle('window:close', async payload => {
    try {
      if (!await canLeave(payload)) { quitting = false; return false; }
      if (!payload.preserveRecovery) await store.write('recovery', null);
      forceClose = true; mainWindow.close(); return true;
    } catch (error) { quitting = false; throw error; } finally { closePending = false; }
  });
  handle('page:import', async payload => {
    if (!await canLeave(payload)) return null;
    const result = await dialog.showOpenDialog(mainWindow, { title: '导入 HTML 页面', properties: ['openFile'], filters: [{ name: 'HTML 页面', extensions: ['html', 'htm'] }] });
    if (result.canceled) return null;
    const page = await importHtml(result.filePaths[0]);
    await store.write('recovery', null); return { page, document: nextDocument() };
  });
  handle('asset:import', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { title: '选择图片', properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }] });
    if (result.canceled) return null;
    const file = result.filePaths[0]; const stat = await fs.stat(file);
    if (stat.size > 8 * 1024 * 1024) throw new Error('图片不能超过 8 MB。');
    const ext = path.extname(file).slice(1).toLowerCase(); const types = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', svg: 'svg+xml' };
    if (!types[ext]) throw new Error('不支持的图片类型。');
    return 'data:image/' + types[ext] + ';base64,' + (await fs.readFile(file)).toString('base64');
  });
  handle('script:validate', script => { if (typeof script !== 'string' || script.length > 2_000_000) throw new Error('脚本过大。'); try { new vm.Script(script); } catch (error) { throw new Error('JavaScript 语法错误：' + error.message); } return true; });
  handle('page:export', async page => {
    const html = buildHtml(page);
    const result = await dialog.showSaveDialog(mainWindow, { title: '导出独立 HTML', defaultPath: (page.name || 'my-page').replace(/[<>:"/\\|?*]/g, '-') + '.html', filters: [{ name: 'HTML 页面', extensions: ['html'] }] });
    if (result.canceled || !result.filePath) return null;
    await atomicWrite(result.filePath, html); return result.filePath;
  });
  handle('page:preview', async page => {
    return openPreview(buildHtml(page, true),page.name);
  });
}
async function openPreview(html,name) {
    const file = path.join(app.getPath('temp'), 'html-studio-' + crypto.randomUUID() + '.html');
    await fs.writeFile(file, html, 'utf8');
    const win = new BrowserWindow({ title: (name || '页面') + ' · 预览', width: 1120, height: 800, show: !process.env.STUDIO_TEST_USER_DATA, autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'studio-preview' } });
    previews.add(win);
    if (!previewSessionReady) { win.webContents.session.on('will-download', event => event.preventDefault()); previewSessionReady = true; }
    win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(pathToFileURL(file).href + '#') && url !== pathToFileURL(file).href) event.preventDefault(); });
    win.on('closed', () => { previews.delete(win); fs.unlink(file).catch(() => {}); });
    await win.loadFile(file); return true;
}
async function createMainWindow() {
    forceClose = false; closePending = false; nextDocument();
    mainWindow = new BrowserWindow({ title: 'HTML Studio', width: 1480, height: 960, minWidth: 1000, minHeight: 720, show: !editorTool && !process.env.STUDIO_TEST_USER_DATA, backgroundColor: '#f3f4f1', icon: path.join(__dirname, process.platform === 'win32' ? '../assets/icon.ico' : '../assets/icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', event => event.preventDefault());
    mainWindow.on('close', event => { if (!forceClose) { event.preventDefault(); if (!closePending) { closePending = true; mainWindow.webContents.send('close:requested'); } } });
    mainWindow.on('closed', () => { activeRequest?.abort(); livePreview.stop().catch(() => {}); for (const win of previews) win.close(); mainWindow = null; });
    await mainWindow.loadFile(indexPath);
    if (debugMode) {
      if (process.env.STUDIO_DEBUG_DEVTOOLS !== '0') {
        mainWindow.webContents.once('devtools-opened', () => console.info('[HTML Studio Debug] DevTools opened'));
        mainWindow.webContents.openDevTools({ mode: 'detach' });
      }
      console.info('[HTML Studio Debug] ready; userData=' + app.getPath('userData'));
    }
}
if (!process.env.STUDIO_TEST_USER_DATA && !app.requestSingleInstanceLock()) app.quit();
else {
  const activate = () => {
    if (quitting || !desktopReady) return;
    if (!mainWindow) createMainWindow().catch(error => dialog.showErrorBox('打开窗口失败', error.message));
    else { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  };
  app.on('second-instance', activate);
  app.on('activate', () => { if (app.isReady()) activate(); });
  app.on('before-quit', event => {
    if (mainWindow && !forceClose) { event.preventDefault(); quitting = true; mainWindow.close(); }
  });
  app.whenReady().then(async () => {
    store = new Store(app.getPath('userData')); library = editorTool ? require('./hub-editor-library.cjs').editorLibrary(hubChannel, app.getPath('userData')) : new PageLibrary(app.getPath('userData'));
    if (!editorTool) await library.migrateRecent(await store.read('recent',[]));
    await loadConfig(); installHandlers();
    const template = menuTemplate(process.platform, action => {
      // 预览获得焦点时，不让菜单意外修改后台工程。
      if (mainWindow && BrowserWindow.getFocusedWindow() === mainWindow) mainWindow.webContents.send('menu:action', action);
    });
    Menu.setApplicationMenu(template ? Menu.buildFromTemplate(template) : null);
    await createMainWindow();
    desktopReady = true;
  }).catch(error => { dialog.showErrorBox('启动失败', error.message); app.exit(1); });
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || quitting) app.quit(); });
