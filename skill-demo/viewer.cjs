const {app,BrowserWindow}=require('electron');
const path=require('node:path');
app.whenReady().then(()=>{const win=new BrowserWindow({width:1100,height:900,show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});win.loadFile(path.join(__dirname,'html-atlas/index.html'));});
app.on('window-all-closed',()=>app.quit());
