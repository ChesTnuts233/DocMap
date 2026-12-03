// 只在 HTML Editor 进程加载；Canvas 通过 HUB 请求文件快照。
window.StudioSerialize = {
  project(page) {
    const editor = grapesjs.init({headless:true,storageManager:false,telemetry:false,allowScripts:false,cssIcons:''});
    try {
      const parsed = editor.Parser.parseHtml(page.html);
      return { format:'html-studio-v2', name:page.name, data:{pages:[{component:{tagName:'body',attributes:page.bodyAttributes||{},components:parsed.html}}],styles:[...(parsed.css||[]),...editor.Parser.parseCss(page.css||'')]}, js:page.js||'', activity:[], ...(page.uiDesign?{uiDesign:page.uiDesign}:{}), ...(page.uiBaseCss!==undefined?{uiBaseCss:page.uiBaseCss}:{}) };
    } finally { editor.destroy(); }
  },
  page(project, id) {
    const editor = grapesjs.init({headless:true,storageManager:false,telemetry:false,allowScripts:false,cssIcons:''});
    try {
      editor.loadProjectData(project.data);
      return {id,name:project.name,html:editor.getHtml(),css:(project.uiDesign?(project.uiBaseCss??STUDIO_VIEW_BASE_CSS)+'\n':'')+editor.getCss()+(project.uiDesign?'\n'+STUDIO_DESIGN_PREVIEW_CSS:''),js:project.js,bodyAttributes:editor.getWrapper().getAttributes()};
    } finally { editor.destroy(); }
  }
};
