(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  let pageScript = STUDIO_SAMPLE.js;
  let uiDesign = null;
  let uiBaseCss = null;
  let mode = 'selection';
  let busy = false;
  let cancelled = false;
  let suspended = true;
  let historyTimer;
  let treeTimer;
  let history = [];
  let historyIndex = -1;
  let modelConfig;
  let activity = [];
  let documentState;
  let revision = 0;
  let savedSnapshot = '';
  let autoTimer;
  let sessionReady = false;
  let pendingResult = null;
  let fileBusy = false;
  let changedFields = new Set();
  const toolMode = document.body.dataset.tool === 'editor';
  let homeActive = !toolMode;
  let pickingGesture;
  let livePreviewEnabled = false, livePreviewTimer;
  const connectButton=$('#connect-page');
  const editor = grapesjs.init({
    container: '#editor', height: '100%', width: 'auto', storageManager: false,
    panels: { defaults: [] }, telemetry: false, allowScripts: false, cssIcons: '',
    components: STUDIO_SAMPLE.html, style: STUDIO_SAMPLE.css,
    deviceManager: { devices: [{ id: 'Desktop', name: 'Desktop', width: '' }, { id: 'Tablet', name: 'Tablet', width: '768px', widthMedia: '900px' }, { id: 'Mobile', name: 'Mobile', width: '390px', widthMedia: '520px' }] },
    canvas: { scripts: [], styles: [] },
    selectorManager: { componentFirst: true },
    undoManager: { trackSelection: false }
  });

  function status(message, error = false) {
    $('#status').textContent = message;
    $('#status').classList.toggle('error', error);
  }
  async function call(promise) {
    const result = await promise;
    if (!result?.ok) throw new Error(result?.error || '操作未完成。');
    return result.data;
  }
  function assertDesign() {
    if (!uiDesign) return;
    if (pageScript.trim()) throw new Error('界面设计模式只修改模板和样式；请把行为需求交给 agent。');
    StudioDesignContract.assert(editor.getHtml(), STUDIO_CONTRACTS.screens[uiDesign.screenId], { design: true });
  }
  function setupDesign() {
    const wasSuspended = suspended; suspended = true;
    try {
      $('#design-bar').hidden = !uiDesign;
      $('#design-state').textContent = uiDesign ? STUDIO_CONTRACTS.screens[uiDesign.screenId].title + ' · 界面设计 · 动态插槽受保护' : '';
      $('#code-js').readOnly = Boolean(uiDesign);
      $('#scope-page').disabled = Boolean(uiDesign);
      if (uiDesign && mode === 'page') setMode('current');
      const doc = editor.Canvas.getDocument();
      doc?.getElementById('studio-design-base')?.remove();
      if (doc) { delete doc.body.dataset.uiDesign; delete doc.body.dataset.view; }
      if (!uiDesign) return;
      if (doc) { doc.body.dataset.uiDesign = uiDesign.screenId; doc.body.dataset.view = uiDesign.screenId === 'home' ? 'home' : 'editor'; const style = doc.createElement('style'); style.id = 'studio-design-base'; style.textContent = (uiBaseCss ?? STUDIO_VIEW_BASE_CSS) + '\n' + STUDIO_DESIGN_PREVIEW_CSS; doc.head.append(style); }
      walk(component => {
        if (component.getAttributes()['data-ui-slot']) component.set({ removable: false, copyable: false, editable: false, droppable: false, draggable: false });
      });
    } finally { suspended = wasSuspended; }
  }
  function walk(fn, root = editor.getWrapper(), depth = -1) {
    if (depth >= 0) fn(root, depth);
    root.components().forEach(child => walk(fn, child, depth + 1));
  }
  function label(component) {
    const tag = component.get('tagName') || '元素';
    const text = component.getEl()?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 28);
    const className = component.getClasses()[0];
    return { tag, name: className || text || tag };
  }
  function selected() { return editor.getSelectedAll().filter(c => c !== editor.getWrapper()); }
  function topLevelSelection(items) {
    const set = new Set(items);
    return items.filter(c => { let parent = c.parent(); while (parent) { if (set.has(parent)) return false; parent = parent.parent(); } return true; });
  }
  function selectComponent(component, multiple = false) {
    if (uiDesign && component) { let parent = component; while (parent && parent !== editor.getWrapper()) { if (parent.getAttributes()['data-ui-slot']) { component = parent; break; } parent = parent.parent(); } }
    if (!component || component === editor.getWrapper()) { if (!multiple) editor.select(); return; }
    if (multiple) editor.selectToggle(component); else editor.select(component);
    refreshSelection();
    if (!multiple) revealSelection();
  }
  function refreshSelection() {
    const items = selected();
    connectButton.disabled=items.length!==1;
    $('#selection-count').textContent = items.length ? '已选择 ' + items.length + ' 个元素' : '未选择元素';
    const list = $('#selected');
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div'); empty.className = 'empty-selection'; empty.textContent = '← 在画布或图层中选择元素'; list.append(empty);
    }
    items.forEach(component => {
      const chip = document.createElement('button'); const info = label(component);
      chip.className = 'selected-chip'; chip.textContent = info.tag + ' · ' + info.name + ' ×';
      chip.title = '从选择中移除'; chip.onclick = () => { editor.selectRemove(component); refreshSelection(); }; list.append(chip);
    });
    const ids = new Set(items.map(c => c.getId()));
    document.querySelectorAll('.layer-row').forEach(row => row.classList.toggle('active', ids.has(row.dataset.id)));
    $('#parent').disabled = items.length !== 1 || !items[0]?.parent() || items[0].parent() === editor.getWrapper();
    ['duplicate', 'delete-element', 'move-up', 'move-down'].forEach(id => { $('#' + id).disabled = !items.length; });
    refreshInspector(); positionNodeTools();
  }
  function refreshTree() {
    const fragment = document.createDocumentFragment();
    walk((component, depth) => {
      if (component.get('type') === 'textnode' || !component.getEl()) return;
      const info = label(component); const row = document.createElement('button');
      const query = $('#layer-search').value.trim().toLowerCase();
      if (query && !(info.tag + ' ' + info.name + ' ' + component.getId() + ' ' + (component.getEl()?.textContent || '')).toLowerCase().includes(query)) return;
      row.className = 'layer-row'; row.dataset.id = component.getId(); row.style.paddingLeft = (8 + Math.min(depth, 5) * 9) + 'px';
      row.title = info.tag + ' · ' + info.name;
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = info.tag;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = info.name;
      row.append(tag, name); row.onclick = event => selectComponent(component, event.ctrlKey || event.metaKey || event.shiftKey);
      row.draggable = true;
      row.ondragstart = event => event.dataTransfer.setData('application/x-studio-node', component.getId());
      row.ondragover = event => { event.preventDefault(); row.classList.add('drag-over'); };
      row.ondragleave = () => row.classList.remove('drag-over');
      row.ondrop = event => {
        event.preventDefault(); row.classList.remove('drag-over');
        const id = event.dataTransfer.getData('application/x-studio-node'); let source;
        walk(c => { if (c.getId() === id) source = c; });
        if (!source || source === component) return;
        try {
          const parent = event.shiftKey ? component : component.parent();
          let current = parent; while (current) { if (current === source) throw new Error('不能把元素移入其自身子节点。'); current = current.parent(); }
          if (!canNest(parent)) throw new Error('请将内容移入容器、区块或列表项。');
          transaction(() => source.move(parent, { at: event.shiftKey ? parent.components().length : component.index() })); status('已调整图层位置。');
        } catch (error) { status(error.message, true); }
      };
      fragment.append(row);
    });
    $('#layers').replaceChildren(fragment); refreshSelection();
  }
  function installPicking(doc = editor.Canvas.getDocument()) {
    if (!doc || doc.__studioPicking) return;
    doc.__studioPicking = true;
    function findModel(target) {
      let node = target; const models = new Map(); walk(c => { if (c.getEl()) models.set(c.getEl(), c); });
      while (node && node !== doc.body) { if (models.has(node)) return models.get(node); node = node.parentElement; }
      return null;
    }
    // 选择框在 documentElement 下，不进入 GrapesJS 工程或导出的页面正文。
    pickingGesture=StudioSelection.install({surface:doc.documentElement,events:doc,selected:()=>selected(),hitTest:StudioSelection.contains,
      candidates:()=>{const items=[];walk(component=>{const el=component.getEl();if(el&&component.get('type')!=='textnode'&&el.getClientRects().length)items.push({item:component,rect:el.getBoundingClientRect()});});return items;},
      select:items=>{editor.select(topLevelSelection(items));refreshSelection();},
      click:event=>selectComponent(findModel(event.target),event.ctrlKey||event.metaKey||event.shiftKey),escape:()=>{editor.select();refreshSelection();}
    });
    // 页面中的按钮和表单仅作选择对象，实际行为留在独立预览中运行。
    doc.addEventListener('mousedown',event=>{event.preventDefault();event.stopImmediatePropagation();},true);
    doc.addEventListener('click', event => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
    doc.addEventListener('dblclick', event => { event.preventDefault(); event.stopImmediatePropagation(); openNodeDialog(); }, true);
    doc.addEventListener('keydown', shortcuts, true);
    doc.addEventListener('scroll', positionNodeTools, true);
  }
  function project() { return { format: 'html-studio-v2', name: $('#project-name').value.trim() || '未命名页面', data: editor.getProjectData(), js: pageScript, activity, ...(uiDesign ? { uiDesign } : {}), ...(uiBaseCss !== null ? {uiBaseCss} : {}) }; }
  function snapshot() { return JSON.stringify(project()); }
  function updateHistoryButtons() {
    $('#undo').disabled = historyIndex <= 0;
    $('#redo').disabled = historyIndex >= history.length - 1;
  }
  function record() {
    clearTimeout(historyTimer);
    if (suspended) return;
    try { assertDesign(); } catch (error) { if (history[historyIndex]) restore(history[historyIndex]); status(error.message, true); return; }
    const value = snapshot();
    if (history[historyIndex] === value) return;
    history = history.slice(0, historyIndex + 1); history.push(value);
    if (history.length > 50) history.shift();
    historyIndex = history.length - 1; updateHistoryButtons();
    documentChanged();
  }
  function restore(value) {
    const project = JSON.parse(value);
    suspended = true; clearTimeout(historyTimer);
    uiDesign = project.uiDesign || null;
    uiBaseCss = project.uiBaseCss ?? null;
    editor.select(); editor.loadProjectData(project.data); pageScript = project.js;
    $('#project-name').value = project.name || '未命名页面'; activity = project.activity || [];
    setupDesign();
    suspended = false; refreshTree(); refreshActivity(); updateHistoryButtons(); documentChanged();
  }
  function undo() { record(); if (historyIndex > 0) { restore(history[--historyIndex]); status('已撤销。'); } }
  function redo() { if (historyIndex < history.length - 1) { restore(history[++historyIndex]); status('已重做。'); } }
  function transaction(fn) {
    record(); const before = snapshot(); suspended = true;
    try { fn(); assertDesign(); setupDesign(); } catch (error) { restore(before); throw error; } finally { suspended = false; }
    record(); refreshTree();
  }
  function sanitizeHtml(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,iframe,object,embed,link,meta,base,style').forEach(el => el.remove());
    doc.querySelectorAll('*').forEach(el => {
      for (const attribute of [...el.attributes]) {
        if (/^on/i.test(attribute.name) || ['srcdoc', 'srcset'].includes(attribute.name) || /^(?:javascript|vbscript):/i.test(attribute.value.replace(/[\s\u0000-\u001f]/g, ''))) el.removeAttribute(attribute.name);
      }
    });
    return doc.body.innerHTML;
  }
  function escapeHtml(text) { const element = document.createElement('div'); element.textContent = text; return element.innerHTML; }
  function getPage() { assertDesign(); return { name: project().name, html: sanitizeHtml(editor.getHtml()), css: (uiDesign ? (uiBaseCss ?? STUDIO_VIEW_BASE_CSS) + '\n' : '') + editor.getCss() + (uiDesign ? '\n' + STUDIO_DESIGN_PREVIEW_CSS : ''), js: pageScript, bodyAttributes: editor.getWrapper().getAttributes() }; }
  function dirty() { return !homeActive && snapshot() !== savedSnapshot; }
  function filePayload() { record(); assertDesign(); return { docId: documentState.id, revision, project: project(), dirty: dirty() }; }
  function updateFileState() {
    const changed = dirty();
    $('#file-state').textContent = (changed ? '● 未保存 · ' : '') + (documentState?.path ? documentState.path.split(/[\\/]/).pop() : '未保存到文件');
    $('#file-state').title = documentState?.path || '';
    $('#file-state').classList.toggle('save-dirty', changed);
    document.title = (changed ? '● ' : '') + project().name + ' — HTML Studio';
  }
  function documentChanged() {
    if (!documentState || !sessionReady) return;
    revision++; window.studio.revision({ docId: documentState.id, revision }); updateFileState();
    clearTimeout(autoTimer); autoTimer = setTimeout(autosave, 700);
    if (pendingResult) discardPending();
    queueLivePreview();
  }
  function queueLivePreview() {
    clearTimeout(livePreviewTimer);
    if (!livePreviewEnabled || homeActive || !sessionReady) return;
    livePreviewTimer = setTimeout(async () => {
      if (!livePreviewEnabled || homeActive || !sessionReady) return;
      try { await call(window.studio.livePreviewUpdate({ docId: documentState.id, page: getPage() })); }
      catch (error) { status('实时预览未更新：' + error.message, true); }
    }, 300);
  }
  // 兼容旧版自身界面设计模板：新增预览入口为可选控件，不改变旧契约。
  $('#live-preview-start')?.addEventListener('click', async () => {
    if (homeActive || !sessionReady) return;
    const button = $('#live-preview-start'); button.disabled = true;
    try {
      const result = await call(window.studio.livePreviewStart({ docId: documentState.id, page: getPage() }));
      livePreviewEnabled = true; if ($('#live-preview-stop')) $('#live-preview-stop').disabled = false;
      showReport('Cindy 实时预览已开启', [
        '在同一台电脑的 Cindy 右侧添加“浏览器”，粘贴下方地址。修改页面后自动同步，无需保存。',
        '评论前先点击预览页右下角“暂停同步”；使用 Cindy 自带评论和截图。预览不执行页面脚本。',
        '此地址仅在运行 Editor 的电脑有效；跨电脑不会自动转发。关闭 Editor 或停止预览后地址失效。'
      ]);
      const input = document.createElement('input'); input.id = 'live-preview-url'; input.readOnly = true; input.value = result.url;
      input.setAttribute('aria-label', 'Cindy 实时预览地址'); input.style.width = '100%';
      $('#report-content').append(input); input.focus(); input.select();
      status('实时预览已开启；文件菜单可以重新查看地址或停止。');
      // 启动等待期间若已有新编辑，再同步当前状态。
      queueLivePreview();
    } catch (error) { status(error.message, true); } finally { button.disabled = false; }
  });
  $('#live-preview-stop')?.addEventListener('click', async () => {
    try { await call(window.studio.livePreviewStop()); livePreviewEnabled = false; clearTimeout(livePreviewTimer); $('#live-preview-stop').disabled = true; status('实时预览已停止。'); }
    catch (error) { status(error.message, true); }
  });
  async function autosave() {
    if (!sessionReady || !documentState) return;
    const payload = filePayload();
    try {
      const result = await call(window.studio.autosave(payload));
      if (documentState.id === payload.docId && revision === payload.revision) $('#autosave-state').textContent = result ? '草稿已保存 ' + new Date(result.time).toLocaleTimeString() : '当前内容已保存';
    } catch (error) { $('#autosave-state').textContent = '自动保存失败'; status(error.message, true); }
  }
  async function saveFile(saveAs = false) {
    if (fileBusy) return;
    fileBusy = true; clearTimeout(autoTimer);
    try {
      const payload = { ...filePayload(), saveAs }; const captured = snapshot();
      const result = await call(window.studio.saveProject(payload));
      if (result) {
        documentState = result.document; savedSnapshot = captured; refreshRecent(result.recent); updateFileState();
        $('#autosave-state').textContent = dirty() ? '有新的未保存修改' : '工程已保存';
        status(result.syncWarning || '编辑工程已保存：' + result.path, Boolean(result.syncWarning));
        if (dirty()) autoTimer = setTimeout(autosave, 200);
      }
    } catch (error) { status(error.message, true); } finally { fileBusy = false; if (sessionReady && dirty()) { clearTimeout(autoTimer); autoTimer = setTimeout(autosave, 200); } }
  }
  function loadDocument(result, isDirty = false) {
    homeActive = false; if (toolMode) document.body.dataset.view = 'editor'; else window.studioHome.hide();
    clearTimeout(autoTimer); clearTimeout(historyTimer); discardPending();
    documentState = result.document; revision = 0; sessionReady = false; suspended = true;
    uiDesign = result.project?.uiDesign || null;
    uiBaseCss = result.project?.uiBaseCss ?? null;
    editor.select();
    if (result.project) {
      editor.loadProjectData(result.project.data); pageScript = result.project.js;
      $('#project-name').value = result.project.name; activity = result.project.activity || [];
    } else {
      const page = result.page;
      editor.loadProjectData({ pages: [{ component: '' }], styles: [] });
      editor.setComponents(sanitizeHtml(page.html)); editor.setStyle(page.css); pageScript = page.js || '';
      editor.getWrapper().addAttributes(page.bodyAttributes || {});
      $('#project-name').value = page.name || '未命名页面'; activity = [];
    }
    setupDesign();
    suspended = false; history = [snapshot()]; historyIndex = 0; savedSnapshot = isDirty ? '' : snapshot();
    sessionReady = true; refreshTree(); refreshActivity(); updateHistoryButtons(); documentChanged();
    if (result.recent) refreshRecent(result.recent);
    requestAnimationFrame(() => editor.refresh());
  }
  function projectFromPage(page) {
    const parsed=editor.Parser.parseHtml(sanitizeHtml(page.html));
    return {format:'html-studio-v2',name:page.name||'新页面',data:{pages:[{component:{tagName:'body',attributes:page.bodyAttributes||{},components:parsed.html}}],styles:[...(parsed.css||[]),...editor.Parser.parseCss(page.css||'')]},js:page.js||'',activity:[],...(page.uiDesign ? {uiDesign:page.uiDesign} : {}),...(page.uiBaseCss !== undefined ? {uiBaseCss:page.uiBaseCss} : {})};
  }
  async function createHomePage(name,parentId=null,page=STUDIO_TEMPLATES.blank) {
    if(fileBusy)return;fileBusy=true;
    try { const result=await call(window.studio.libraryCreate({...filePayload(),newProject:projectFromPage({...page,name}),parentId}));if(result){loadDocument(result);status('页面已加入首页，修改后可继续保存。');} } finally { fileBusy=false; }
  }
  async function openHomePage(nodeId) {
    if(fileBusy)return;fileBusy=true;
    try { const result=await call(window.studio.libraryOpen({...filePayload(),nodeId}));if(result){loadDocument(result);status('页面已打开。');} } finally { fileBusy=false; }
  }
  async function importHomePage() {
    if(fileBusy)return;fileBusy=true;let page;
    try { page=await call(window.studio.libraryImport(filePayload())); } finally { fileBusy=false; }
    if(page){await createHomePage(page.name,null,page);showReport('HTML 导入报告',['页面已加入首页，支持的资源已内嵌。',...page.warnings]);}
  }
  async function goHome() {
    if(toolMode) { try { await call(window.studio.toolKanban()); } catch(error) { status(error.message,true); } return; }
    if(fileBusy||homeActive)return;fileBusy=true;clearTimeout(autoTimer);
    try {
      const result=await call(window.studio.libraryHome({...filePayload(),preserveRecovery:!sessionReady}));
      if(result){if(busy){cancelled=true;window.studio.cancel().catch(()=>{});}clearTimeout(historyTimer);discardPending();documentState=result.document;revision=0;sessionReady=false;suspended=true;homeActive=true;await window.studioHome.show();document.title='我的页面 — HTML Studio';}
    }catch(error){status(error.message,true);}finally{fileBusy=false;if(!homeActive&&sessionReady&&dirty())autoTimer=setTimeout(autosave,200);}
  }
  async function openFile(recentPath) {
    if (fileBusy) return; fileBusy = true;
    try {
      const result = await call(window.studio.openProject({ ...filePayload(), recentPath }));
      if (result) { loadDocument(result); status('工程已打开，可继续编辑。'); }
    } catch (error) { status(error.message, true); if(homeActive)window.studioHome.message(error.message,true); } finally { fileBusy = false; }
  }
  function refreshRecent(items = []) {
    $('#recent-projects').replaceChildren();
    if (!items.length) { const item = document.createElement('small'); item.textContent = '暂无最近工程'; $('#recent-projects').append(item); }
    for (const item of items) {
      const button = document.createElement('button'); button.textContent = item.name; button.title = item.path;
      button.onclick = () => { $('.file-menu').open = false; openFile(item.path); }; $('#recent-projects').append(button);
    }
  }
  function refreshActivity() {
    $('#activity-list').replaceChildren();
    if (!activity.length) $('#activity-list').textContent = '暂无记录';
    for (const item of [...activity].reverse()) {
      const article = document.createElement('article'); const time = document.createElement('time');
      time.textContent = new Date(item.time).toLocaleString(); const body = document.createElement('div'); body.textContent = item.prompt + ' → ' + item.summary;
      article.append(time, body); $('#activity-list').append(article);
    }
  }
  function showReport(title, lines) {
    $('#report-title').textContent = title; $('#report-content').replaceChildren();
    const list = document.createElement('ul'); list.className = 'report-list';
    for (const text of lines) { const item = document.createElement('li'); item.textContent = text; list.append(item); }
    $('#report-content').append(list); $('#report-dialog').showModal();
  }
  function requestContext() {
    const items = topLevelSelection(selected());
    if (mode === 'selection' && !items.length) throw new Error('请先在画布或图层中选择元素。');
    return { mode: mode === 'selection' ? 'selection' : 'page', ...(mode === 'current' ? { currentPage: { ...getPage(), ...(uiDesign ? {css:editor.getCss()} : {}) } } : {}), ...(uiDesign ? { uiContract: STUDIO_CONTRACTS.screens[uiDesign.screenId] } : {}), prompt: $('#prompt').value.trim(), selection: items.map(component => {
      const el = component.getEl(); const computed = el ? el.ownerDocument.defaultView.getComputedStyle(el) : null;
      const computedStyles = {}; ['display', 'color', 'background-color', 'font-size', 'padding', 'margin', 'border-radius', 'gap'].forEach(key => { if (computed) computedStyles[key] = computed.getPropertyValue(key); });
      return { id: component.getId(), tag: component.get('tagName'), html: component.toHTML(), styles: component.getStyle(), computedStyles };
    }) };
  }
  function setBusy(value) { busy = value; $('#apply').disabled = value; $('#apply').textContent = value ? '正在处理…' : '✦ 生成修改方案'; $('#cancel').hidden = !value; }
  function discardPending() { pendingResult = null; $('#review').hidden = true; $('#tab-ai').textContent = '✦ AI 助手'; }
  function applyPending() {
    if (!pendingResult) return;
    const { result, request, before, docId } = pendingResult;
    try {
      if (docId !== documentState.id || before !== snapshot()) throw new Error('页面已变化，请重新生成修改方案。');
      transaction(() => {
        if (result.page) {
          editor.select(); editor.setComponents(sanitizeHtml(result.page.html)); editor.setStyle(result.page.css); pageScript = result.page.js;
        } else {
          const models = new Map(); walk(c => models.set(c.getId(), c));
          for (const update of result.updates) if (!models.has(update.id)) throw new Error('目标元素已不存在，本次修改已回退。');
          for (const update of result.updates) {
            const component = models.get(update.id);
            if (update.styles) component.addStyle(update.styles);
            if (update.attributes) component.addAttributes(update.attributes);
            if (update.text !== undefined) component.components(escapeHtml(update.text));
            if (update.html !== undefined) component.components(sanitizeHtml(update.html));
          }
        }
        activity = [...activity, { prompt: request.prompt, summary: result.summary, time: new Date().toISOString() }].slice(-30);
      });
      discardPending(); refreshActivity(); status(result.summary + ' 可使用左上角撤销。');
    } catch (error) { discardPending(); status(error.message, true); }
  }
  async function applyAI() {
    if (busy) return;
    try {
      if (!$('#prompt').value.trim()) throw new Error('请先输入修改要求。');
      const request = requestContext();
      const before = snapshot(); const docId = documentState.id; discardPending(); cancelled = false; setBusy(true);
      status(modelConfig?.demo ? '正在应用本地演示规则…' : '正在请求模型。选中元素的 HTML、样式和提示词将发送至已配置接口。');
      const result = await call(window.studio.modify(request));
      if (cancelled) { status('已取消请求，页面未修改。'); return; }
      if (docId !== documentState.id || before !== snapshot()) throw new Error('等待期间页面已发生变化，本次结果未应用。请基于最新页面重新提交。');
      if (result.page?.js) await call(window.studio.validateScript(result.page.js));
      pendingResult = { result, request, before, docId };
      $('#review-summary').textContent = result.summary;
      $('#review-details').textContent = result.page ? '范围：整个页面\nHTML：' + result.page.html.length + ' 字符\nCSS：' + result.page.css.length + ' 字符\nJavaScript：' + result.page.js.length + ' 字符\n应用后替换当前页面，可撤销。' : result.updates.map(update => {
        const original = request.selection.find(item => item.id === update.id);
        const lines = ['目标：' + original.tag + ' #' + update.id];
        for (const [key, value] of Object.entries(update.styles || {})) lines.push(key + '：' + (original.computedStyles[key] || original.styles[key] || '未设置') + ' → ' + value);
        if (update.text !== undefined) lines.push('新文字：' + update.text);
        if (update.html !== undefined) lines.push('替换内部 HTML：' + update.html.slice(0, 500));
        if (update.attributes) lines.push('属性：' + JSON.stringify(update.attributes));
        return lines.join('\n');
      }).join('\n\n');
      $('#review').hidden = false; $('#tab-ai').textContent = '✦ AI 助手 · 方案就绪';
      status('修改方案已生成，查看后点击“应用修改”。');
    } catch (error) { status(error.message, true); } finally { setBusy(false); }
  }
  function setMode(next) {
    if (busy) return;
    if (uiDesign && next === 'page') next = 'current';
    mode = next; ['selection', 'current', 'page'].forEach(value => $('#scope-' + value).classList.toggle('active', mode === value));
    $('#scope-hint').textContent = mode === 'page' ? '生成新页面并替换当前内容，应用前可审阅。' : mode === 'current' ? '发送当前整页 HTML/CSS/JS，保留未要求修改的内容。' : '只修改选中的元素；父子同时选中时，以父级为范围。';
    $('#prompt').placeholder = mode === 'page' ? '例如：生成一个带分类切换的咖啡店菜单页面' : mode === 'current' ? '例如：保留布局，改成深色主题并增加导航交互' : '例如：圆角 24px，内边距 32px，添加阴影'; setBusy(false);
  }
  function shortcuts(event) {
    if(homeActive)return;
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') { if(pickingGesture?.cancel())return;editor.select(); refreshSelection(); return; }
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable;
    if ((event.key === 'Delete' || (window.studio.platform === 'darwin' && event.key === 'Backspace')) && !typing) { event.preventDefault(); deleteElements(); return; }
    if (!event.ctrlKey && !event.metaKey) return;
    if (event.key.toLowerCase() === 's') { event.preventDefault(); saveFile(event.shiftKey); return; }
    if (event.key.toLowerCase() === 'd' && !typing) { event.preventDefault(); duplicateElements(); return; }
    if (event.key === 'Enter') { event.preventDefault(); applyAI(); return; }
    if (typing) return;
    if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.stopImmediatePropagation(); event.shiftKey ? redo() : undo(); }
    if (event.key.toLowerCase() === 'y') { event.preventDefault(); event.stopImmediatePropagation(); redo(); }
  }
  function showTab(tab) { $('#ai-pane').hidden = tab !== 'ai'; $('#inspector').hidden = tab !== 'properties'; $('#tab-ai').classList.toggle('active', tab === 'ai'); $('#tab-properties').classList.toggle('active', tab === 'properties'); }
  function positionNodeTools() {
    const element = selected().at(-1)?.getEl(); const toolbar = $('#node-tools');
    if (!element) { toolbar.hidden = true; return; }
    const frame = editor.Canvas.getFrameEl().getBoundingClientRect(); const rect = element.getBoundingClientRect();
    const visible = rect.bottom > 0 && rect.top < frame.height && rect.right > 0 && rect.left < frame.width;
    toolbar.hidden = !visible;
    if (visible) { toolbar.style.left = Math.max(frame.left, Math.min(frame.left + rect.left, frame.right - 155)) + 'px'; toolbar.style.top = Math.max(frame.top, frame.top + rect.top - 35) + 'px'; }
  }
  function revealSelection() { selected().at(-1)?.getEl()?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); positionNodeTools(); }
  function openNodeDialog() {
    if (!selected().length || busy) return;
    $('#node-dialog-title').textContent = '修改 ' + selected().length + ' 个选中元素'; $('#node-prompt').value = ''; $('#node-dialog').showModal(); $('#node-prompt').focus();
  }
  function canContain(component) { return component && !['img','input','br','hr','video','audio','source','svg','path'].includes(component.get('tagName')); }
  function canNest(component) { return component && (component === editor.getWrapper() || ['div','section','article','main','aside','header','footer','nav','li','form','fieldset','figure'].includes(component.get('tagName'))); }
  function refreshInspector() {
    const items = selected(); changedFields.clear();
    $('#inspector-hint').textContent = items.length ? '已选择 ' + items.length + ' 个元素 · ' + items.map(c => c.get('tagName')).join(', ') : '先选择一个或多个元素。';
    $('#properties-apply').disabled = !items.length;
    const single = items.length === 1 ? items[0] : null;
    $('#prop-text').disabled = !single || !canContain(single);
    $('#prop-text').value = single?.getEl()?.textContent || '';
    for (const name of ['href','src','title']) {
      const input = $('#prop-' + name); input.disabled = !single;
      input.value = single ? (single.getAttributes()[name === 'title' && single.get('tagName') === 'img' ? 'alt' : name] || '') : '';
    }
    document.querySelectorAll('[data-style]').forEach(input => {
      input.disabled = !items.length;
      const values = items.map(c => c.getStyle()[input.dataset.style] || c.getEl()?.ownerDocument.defaultView.getComputedStyle(c.getEl()).getPropertyValue(input.dataset.style) || '');
      input.value = values.length && values.every(value => value === values[0]) ? values[0] : '';
    });
  }
  function validUrl(value) { return !value || /^(https?:|mailto:|tel:|#|\/|\.\/|\.\.\/|data:image\/(png|jpeg|gif|webp|svg\+xml);)/i.test(value); }
  function applyProperties(event) {
    event.preventDefault(); const items = selected(); if (!items.length) return;
    const updates = [...changedFields].map(id => [id, $('#' + id).value.trim()]);
    try {
      for (const [id, value] of updates) {
        if (id.startsWith('style-') && value && !CSS.supports(id.slice(6), value)) throw new Error('无效样式：' + id.slice(6) + ' = ' + value);
        if (['prop-href','prop-src'].includes(id) && !validUrl(value)) throw new Error('请输入 HTTP、锚点、相对链接或内嵌图片地址。');
      }
      transaction(() => {
        for (const component of items) for (const [id,value] of updates) {
          if (id.startsWith('style-')) { if (value) component.addStyle({ [id.slice(6)]: value }); else component.removeStyle(id.slice(6)); }
          else if (items.length === 1) {
            if (id === 'prop-text') component.components(escapeHtml($('#prop-text').value));
            else { const key = id === 'prop-title' && component.get('tagName') === 'img' ? 'alt' : id.slice(5); if (value) component.addAttributes({ [key]: value }); else component.removeAttributes(key); }
          }
        }
      }); status('属性已更新，可撤销。');
    } catch (error) { status(error.message, true); }
  }
  function deleteElements() {
    const items = topLevelSelection(selected()); if (!items.length) return;
    try { transaction(() => { editor.select(); items.forEach(c => c.remove()); }); status('已删除 ' + items.length + ' 个元素，可撤销。'); }
    catch (error) { status(error.message, true); }
  }
  function duplicateElements() {
    const items = topLevelSelection(selected()); if (!items.length) return;
    try { const copies = []; transaction(() => {
      for (const item of items) { const copy = item.clone(); item.parent().components().add(copy, { at: item.index() + 1 }); copies.push(copy); }
      editor.select(copies);
    }); revealSelection(); status('已复制选中元素，可撤销。'); } catch (error) { status(error.message, true); }
  }
  function moveElements(direction) {
    let items = topLevelSelection(selected()); if (direction > 0) items = items.reverse();
    try { transaction(() => { for (const item of items) { const parent = item.parent(); const target = item.index() + direction; if (target >= 0 && target < parent.components().length) item.move(parent, { at: target + (direction > 0 ? 1 : 0) }); } });
    revealSelection(); status('已调整元素顺序。'); } catch (error) { status(error.message, true); }
  }
  async function insertElement(type) {
    try {
      const blocks = { text: '<p style="padding:12px;line-height:1.8">在这里写下你的想法。</p>', heading: '<h2 style="font-size:32px;padding:12px">新的标题</h2>', button: '<button style="padding:12px 24px;background:#265a45;color:white;border:0;border-radius:8px">点击按钮</button>', container: '<section style="padding:32px;min-height:140px;border:1px dashed #bcccb0"><p>新的内容容器</p></section>', card: '<article style="padding:24px;background:#f1f5e9;border-radius:12px"><h3>新的卡片</h3><p>在这里添加内容描述。</p></article>', columns: '<section style="display:flex;flex-wrap:wrap;gap:20px;padding:20px"><div style="flex:1;min-width:180px;padding:24px;background:#edf3e4"><h3>左侧内容</h3></div><div style="flex:1;min-width:180px;padding:24px;background:#f0eee6"><h3>右侧内容</h3></div></section>' };
      let html = blocks[type];
      if (type === 'image') { const src = await call(window.studio.importAsset()); if (!src) return; html = '<img alt="导入图片" src="' + src + '" style="max-width:100%;height:auto">'; }
      if (!html) return;
      let parent = selected().length === 1 ? selected()[0] : editor.getWrapper();
      while (!canNest(parent)) parent = parent.parent() || editor.getWrapper();
      transaction(() => { const added = parent.append(html); editor.select(added[0]); }); revealSelection(); status('已插入组件。');
    } catch (error) { status(error.message, true); }
  }
  function showConfig(config) {
    modelConfig = config; $('#demo-mode').checked = config.demo; $('#endpoint').value = config.endpoint; $('#model').value = config.model;
    $('#api-key').value = ''; $('#clear-key').checked = false;
    $('#remember-key').checked = Boolean(config.rememberKey); $('#remember-key').disabled = !config.canEncrypt;
    $('#timeout-seconds').value = config.timeoutSeconds || 120; $('#max-tokens').value = config.maxTokens || 0;
    $('#key-state').textContent = config.hasKey ? (config.rememberKey ? '密钥已通过系统加密保存；留空将继续使用。' : '密钥仅在本次会话中保存；留空将继续使用。') : '密钥不进入工程或 HTML；勾选“记住”后使用系统加密保存。';
    $('#model-badge').textContent = config.demo ? '本地演示 · 不调用模型' : config.model + ' · 自定义接口';
  }
  async function saveModelConfig() {
    return call(window.studio.saveConfig({ demo: $('#demo-mode').checked, endpoint: $('#endpoint').value.trim(), model: $('#model').value.trim(), apiKey: $('#api-key').value, clearKey: $('#clear-key').checked, rememberKey: $('#remember-key').checked, timeoutSeconds: Number($('#timeout-seconds').value), maxTokens: Number($('#max-tokens').value) }));
  }
  $('#settings-open').onclick = () => { $('#settings-error').textContent = ''; $('#settings-dialog').showModal(); };
  $('#settings-close').onclick = () => $('#settings-dialog').close();
  $('#settings-form').onsubmit = async event => {
    event.preventDefault();
    try {
      const config = await saveModelConfig();
      showConfig(config); $('#settings-dialog').close(); status(config.demo ? '已切换为本地演示模式。' : '模型配置已保存。提交一次修改可验证连接。');
    } catch (error) { $('#settings-error').textContent = error.message; }
  };
  $('#apply').onclick = applyAI;
  $('#cancel').onclick = async () => { cancelled = true; await call(window.studio.cancel()).catch(error => status(error.message, true)); };
  $('#scope-selection').onclick = () => setMode('selection'); $('#scope-page').onclick = () => setMode('page'); $('#scope-current').onclick = () => setMode('current');
  $('#clear-selection').onclick = () => { editor.select(); refreshSelection(); };
  $('#parent').onclick = () => { const item = selected()[0]; if (item?.parent()) selectComponent(item.parent()); };
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  document.addEventListener('keydown', shortcuts, true);
  document.querySelectorAll('[data-prompt]').forEach(button => { button.onclick = () => { $('#prompt').value = button.dataset.prompt; $('#prompt').focus(); }; });
  document.querySelectorAll('[data-device]').forEach(button => { button.onclick = () => { editor.setDevice(button.dataset.device); document.querySelectorAll('[data-device]').forEach(item => item.classList.toggle('active', item === button)); }; });
  $('#preview').onclick = async () => { try { await call(window.studio.preview(getPage())); status('已打开独立预览，页面交互在预览中运行。'); } catch (error) { status(error.message, true); } };
  $('#export').onclick = async () => { try { const file = await call(window.studio.exportHtml(getPage())); if (file) status('HTML 已导出：' + file); } catch (error) { status(error.message, true); } };
  $('#save-project').onclick = () => saveFile(false);
  $('#open-project').onclick = () => openFile();
  $('#save-as').onclick = () => { $('.file-menu').open = false; saveFile(true); };
  $('#project-name').onchange = () => { if (!$('#project-name').value.trim()) $('#project-name').value = '未命名页面'; record(); };
  $('#layer-search').oninput = refreshTree;
  $('#tab-ai').onclick = () => showTab('ai'); $('#tab-properties').onclick = () => showTab('properties');
  $('#node-ai').onclick = openNodeDialog; $('#node-properties').onclick = () => showTab('properties');
  connectButton.onclick=async()=>{
    try{
      if(busy||fileBusy)throw new Error('请等待当前修改或文件操作完成后再连接页面。');
      const items=selected();if(items.length!==1)throw new Error('请只选中一个触发元素。');
      const component=items[0],capturedId=documentState.id;
      const elementId=String(component.getAttributes().id||'link-'+crypto.randomUUID());
      const nodes=await call(window.studio.libraryList());
      const source=nodes.find(n=>n.path===documentState.path);
      const existing=(await call(window.studio.libraryLinks())).find(l=>l.sourceId===source?.id&&l.elementId===elementId);
      await window.studioRelations.openEditor({...existing,sourceId:source?.id,sourceName:project().name,elementId,element:{id:elementId,label:label(component).name+' · #'+elementId},label:existing?.label||label(component).name,
        beforeSave:async()=>{
          if(documentState.id!==capturedId||busy||fileBusy)throw new Error('当前页面已变化，请重新选择元素。');
          let collisions=0;walk(c=>{if(c!==component&&c.getAttributes().id===elementId)collisions++;});
          if(collisions)throw new Error('元素 ID 重复，请先在属性面板设置唯一 ID。');
          if(component.getAttributes().id!==elementId)transaction(()=>component.addAttributes({id:elementId}));
          await saveFile();
          if(!documentState.path||dirty())throw new Error('请先成功保存当前页面，再保存连接。');
          const saved=(await call(window.studio.libraryList())).find(n=>n.path===documentState.path);
          if(!saved)throw new Error('当前工程尚未加入页面目录。');return saved.id;
        },onSaved:()=>status('点击连接已保存。返回首页可查看关系图、预览或导出关联页面。')});
    }catch(error){status(error.message,true);}
  };
  $('#node-submit').onclick = () => { $('#prompt').value = $('#node-prompt').value; $('#node-dialog').close(); setMode('selection'); showTab('ai'); applyAI(); };
  $('#review-apply').onclick = applyPending; $('#review-discard').onclick = () => { discardPending(); status('已放弃修改方案，页面未变。'); };
  $('#properties-form').onsubmit = applyProperties;
  $('#properties-form').addEventListener('input', event => { if (event.target.id) changedFields.add(event.target.id); });
  $('#duplicate').onclick = duplicateElements; $('#delete-element').onclick = deleteElements;
  $('#move-up').onclick = () => moveElements(-1); $('#move-down').onclick = () => moveElements(1);
  $('#insert-element').onclick = () => insertElement($('#insert-type').value);
  $('#image-import').onclick = async () => {
    if (selected().length === 1 && selected()[0].get('tagName') === 'img') {
      try { const src = await call(window.studio.importAsset()); if (src) { transaction(() => selected()[0].addAttributes({ src })); status('图片已替换。'); } } catch (error) { status(error.message, true); }
    } else await insertElement('image');
  };
  window.addEventListener('resize', positionNodeTools);
  $('#test-connection').onclick = async () => {
    $('#test-connection').disabled = true; $('#connection-state').textContent = '正在验证模型连接…';
    try { showConfig(await saveModelConfig()); const result = await call(window.studio.testConfig()); $('#connection-state').textContent = '连接成功：' + result.model + ' · ' + result.milliseconds + ' ms'; } catch (error) { $('#connection-state').textContent = error.message; } finally { $('#test-connection').disabled = false; }
  };
  $('#new-project').onclick = () => { $('.file-menu').open = false; $('#new-dialog').showModal(); };
  document.querySelectorAll('[data-template]').forEach(button => { button.onclick = async () => {
    if (fileBusy) return; fileBusy = true;
    try {
      const result = await call(window.studio.newProject(filePayload()));
      if (result) { const page = button.dataset.template === 'sample' ? { ...STUDIO_SAMPLE, name: '品牌展示页' } : STUDIO_TEMPLATES[button.dataset.template]; loadDocument({ ...result, page }, true); $('#new-dialog').close(); status('新页面已创建。'); }
    } catch (error) { status(error.message, true); } finally { fileBusy = false; }
  }; });
  $('#import-html').onclick = async () => {
    $('.file-menu').open = false; if (fileBusy) return; fileBusy = true;
    try { const result = await call(window.studio.importHtml(filePayload())); if (result) { loadDocument(result, true); showReport('HTML 导入报告', ['页面已导入。样式和支持的本地资源已内嵌；脚本仅在预览中运行。', ...result.page.warnings]); status('HTML 已导入，请保存工程。'); } } catch (error) { status(error.message, true); } finally { fileBusy = false; }
  };
  $('#recovery-dialog').addEventListener('cancel', event => event.preventDefault());
  $('#recovery-restore').onclick = async () => { try { const result = await call(window.studio.recover(true)); loadDocument(result, true); $('#recovery-dialog').close(); status('草稿已恢复，请保存工程。'); } catch (error) { status(error.message, true); } };
  $('#recovery-discard').onclick = async () => { try { await call(window.studio.recover(false)); sessionReady = true; $('#recovery-dialog').close(); } catch (error) { status(error.message, true); } };
  $('#code-open').onclick = () => {
    const page = getPage(); $('#code-html').value = page.html; $('#code-css').value = uiDesign ? editor.getCss() : page.css; $('#code-js').value = page.js; $('#code-error').textContent = ''; $('#code-dialog').showModal();
  };
  document.querySelectorAll('[data-code-tab]').forEach(button => { button.onclick = () => {
    document.querySelectorAll('[data-code-tab]').forEach(item => item.classList.toggle('active', item === button));
    ['html','css','js'].forEach(type => { $('#code-' + type).hidden = type !== button.dataset.codeTab; });
  }; });
  $('#code-apply').onclick = async () => {
    try {
      const js = $('#code-js').value; await call(window.studio.validateScript(js));
      if (/<\/style/i.test($('#code-css').value)) throw new Error('CSS 中不能包含 style 结束标签。');
      transaction(() => { editor.select(); editor.setComponents(sanitizeHtml($('#code-html').value)); editor.setStyle($('#code-css').value); pageScript = js; });
      $('#code-dialog').close(); status('页面代码已更新，可撤销。');
    } catch (error) { $('#code-error').textContent = error.message; }
  };
  $('#help-open').onclick = () => { $('.file-menu').open = false; showReport('HTML Studio 使用帮助', [
    '点击或在图层中选择元素；Ctrl/Command/Shift 点击多选。双击或元素旁“AI 修改”打开对话框。',
    '属性面板支持文字、样式、链接和图片；多选时批量修改样式。工具栏可以插入、复制、删除和调整顺序。图层拖放用于排序，按 Shift 拖放可移入容器。',
    'AI 支持所选元素、整页修改与新页面生成。结果先审阅再应用；本地演示是固定规则，不调用真实模型。',
    '模型设置支持 OpenAI 兼容 Chat Completions 地址、模型名和密钥；可使用系统加密记住密钥，并测试连接。',
    'Ctrl/Command+S 保存、Ctrl/Command+Shift+S 另存、Ctrl/Command+Z 撤销、Ctrl/Command+Shift+Z 重做、Ctrl/Command+D 复制、Delete 删除（Mac 可用退格键）、Ctrl/Command+Enter 请求 AI。',
    '自动草稿用于重启恢复；编辑工程与导出 HTML 分开保存。导入普通 HTML 时会给出资源兼容报告。',
    '页面脚本仅在独立预览与导出页面执行；预览禁止外部导航、网络 API 和编辑器权限。',
    '本版是本地单用户、单页面工程；不包含 React 构建、后端、云端协作与自动更新。'
  ]); };
  window.studio.onMenu(action => {
    if (!documentState) return;
    if(homeActive){if(document.querySelector('dialog[open]'))return;const routes={'new-project':'home-new','import-html':'home-import','open-project':'home-open','settings-open':'home-model'};if(routes[action])document.getElementById(routes[action]).click();return;}
    if (action === 'undo' || action === 'redo') {
      let active = document.activeElement;
      if (active?.tagName === 'IFRAME') active = active.contentDocument?.activeElement;
      if (active && (['INPUT', 'TEXTAREA'].includes(active.tagName) || active.isContentEditable)) { active.ownerDocument.execCommand(action); return; }
    }
    if (document.querySelector('dialog[open]')) return;
    const allowed = ['new-project', 'open-project', 'save-project', 'save-as', 'import-html', 'export', 'settings-open', 'help-open', 'preview', 'undo', 'redo'];
    if (allowed.includes(action)) document.getElementById(action)?.click();
  });
  window.studio.onClose(async () => { try { clearTimeout(autoTimer); await call(window.studio.requestClose({ ...filePayload(), preserveRecovery: !sessionReady })); } catch (error) { status(error.message, true); } });
  window.studio.onSaved(result => {
    if (!documentState || result.document.id !== documentState.id) return;
    documentState = result.document; savedSnapshot = JSON.stringify(result.project); refreshRecent(result.recent); updateFileState();
  });
  $('#back-home').onclick=goHome;
  document.querySelectorAll('[data-design-screen]').forEach(button => { button.onclick = async () => {
    if (fileBusy) return;
    button.disabled = true; $('#design-error').textContent = '';
    try { const source = await call(window.studio.designSource(button.dataset.designScreen)); await createHomePage(source.name, null, source); $('#design-dialog').close(); status('界面设计已加入首页。可点选、修改样式和布局；完成后点击“导出给 agent”。'); }
    catch (error) { $('#design-error').textContent = error.message; } finally { button.disabled = false; }
  }; });
  $('#design-check').onclick = () => { try { assertDesign(); status('检查通过：行为节点、绑定标记与动态插槽完整。'); } catch (error) { status(error.message, true); } };
  $('#design-handoff').onclick = async () => {
    try { assertDesign(); const file = await call(window.studio.designExport({ uiDesign, html: editor.getHtml(), css: editor.getCss() })); if (file) showReport('设计包已导出', [file, '设计包包含 HTML、CSS、自包含预览、源码指纹和 agent 接入说明。', '把设计包与当前源码交给 agent，先检查差异，再接入模板、实现新增行为并构建下一版。当前运行版本不会自动改变。']); }
    catch (error) { status(error.message, true); }
  };
  editor.on('component:selected component:deselected', refreshSelection);
  editor.on('canvas:frame:load:body', event => { installPicking(event?.window?.document); setupDesign(); });
  editor.on('update', () => {
    if (suspended) return;
    clearTimeout(historyTimer); historyTimer = setTimeout(record, 180);
    clearTimeout(treeTimer); treeTimer = setTimeout(refreshTree, 100);
  });
  editor.on('load', async () => {
    try {
      const session = await call(window.studio.getSession()); documentState = session.document;
      installPicking(); refreshTree(); suspended = false; record(); savedSnapshot = snapshot();
      refreshRecent(session.recent); $('.version').textContent = session.version; updateFileState();
      if (session.recovery) { $('#recovery-info').textContent = (session.recovery.project?.name || '未命名页面') + ' · ' + new Date(session.recovery.time).toLocaleString(); $('#recovery-dialog').showModal(); }
      else sessionReady = true;
      if (!toolMode) await window.studioHome.init({
        design:()=>{ $('#design-error').textContent = ''; $('#design-dialog').showModal(); },
        create:createHomePage,open:openHomePage,openProject:()=>openFile(),importHtml:importHomePage,settings:()=>$('#settings-open').click(),
        demo:async()=>{if(fileBusy)return;fileBusy=true;try{const result=await call(window.studio.newProject(filePayload()));if(result){loadDocument({...result,page:{...STUDIO_SAMPLE,name:'示例页面'}});status('正在体验示例，保存工程后会加入首页。');}}finally{fileBusy=false;}}
      });
      if(homeActive)document.title='我的页面 — HTML Studio';
      document.body.dataset.ready = 'true';
      if (toolMode) { $('#back-home').textContent = '打开 Kanban'; await call(window.studio.toolReady()); }
    } catch (error) { status(error.message, true); }
  });
  if (toolMode) {
    window.studio.onToolWarning(message => status(message, true));
    window.studio.onToolRequest(async request => {
      let acquired = false;
      try {
        if (request.method === 'render') {
          const items = request.input.items.map(item => { const project = item.project || StudioSerialize.project(item.page); return {id:item.id,project,page:StudioSerialize.page(project,item.id)}; });
          await window.studio.toolReply({id:request.id,value:{items}}); return;
        }
        if (fileBusy || busy || document.querySelector('dialog[open]')) throw new Error('编辑器正在操作中，请完成当前操作后重新打开');
        fileBusy = true; acquired = true;
        const input=request.input;
        const payload=()=>({...filePayload(),toolInvocationId:request.invocationId});
        await call(window.studio.toolCancelled());
        let result;
        if (input.action === 'open') {
          const nodes=await call(window.studio.libraryList()), node=nodes.find(node=>node.id===input.nodeId);
          if (!node) throw new Error('页面节点不存在');
          if (documentState.path===node.path) result={alreadyOpen:true};
          else result=await call(window.studio.libraryOpen({...payload(),nodeId:input.nodeId}));
        } else if (input.action === 'file') result=await call(window.studio.openProject(payload()));
        else if (input.action === 'settings') { $('#settings-open').click(); result={alreadyOpen:true}; }
        else {
          let page;
          if (input.action === 'import') page=await call(window.studio.libraryImport(payload()));
          else if(input.action==='design') page=await call(window.studio.designSource(input.screenId||'workspace'));
          else page={...(input.action==='demo'?STUDIO_SAMPLE:STUDIO_TEMPLATES.blank),name:input.name||(input.action==='demo'?'示例页面':'新页面')};
          if (page) result=await call(window.studio.libraryCreate({...payload(),newProject:projectFromPage(page),parentId:input.parentId||null}));
        }
        if (result && !result.alreadyOpen) loadDocument(result);
        // 等待模型载入及布局完成，启动进程本身不等于页面打开成功。
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await window.studio.toolReply({id:request.id,value:{status:result?'ready':'cancelled',path:documentState.path,documentId:documentState.id}});
      } catch(error) { await window.studio.toolReply({id:request.id,error:error.message}); status(error.message,true); }
      finally { if(acquired) fileBusy=false; }
    });
  }
  call(window.studio.getConfig()).then(showConfig).catch(error => status(error.message, true));
})();
