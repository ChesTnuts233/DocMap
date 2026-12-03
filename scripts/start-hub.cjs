// 源码双工具入口；默认使用本项目隔离的 HUB_HOME，不操作用户已有 HUB 实例。
const fs=require('node:fs/promises'),path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {prepare}=require('./prepare-hub.cjs');
const run=promisify(execFile),root=path.resolve(__dirname,'..');
(async()=>{
  const dir=path.join(root,'.kanban-hub'),configFile=path.join(dir,'local.json'),legacyFile=path.join(root,'.docmap-hub','local.json');
  const argument=name=>{const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1];};
  const readConfig=file=>fs.readFile(file,'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  const config=(await readConfig(configFile))||(await readConfig(legacyFile))||{};
  const executable=argument('--hub')||process.env.HUB_EXECUTABLE||config.executable;
  if(!executable)throw new Error('请先配置真实 HUB：node scripts/start-hub.cjs --hub <hub.exe 或 hub 的绝对路径>。详见 docs/HUB-SPLIT.md');
  if(!path.isAbsolute(executable))throw new Error('HUB 可执行文件必须为绝对路径');
  await fs.access(executable);
  const hubHome=path.resolve(argument('--home')||process.env.HUB_HOME||config.hubHome||path.join(dir,'hub-home'));
  await fs.mkdir(dir,{recursive:true});
  const env={...process.env,HUB_HOME:hubHome,HUB_NODE:process.execPath};delete env.ELECTRON_RUN_AS_NODE;
  const hub=async(...args)=>{const result=await run(executable,[...args,'--json'],{env,windowsHide:true,timeout:150000,maxBuffer:4*1024*1024});return JSON.parse(result.stdout);};
  if(process.argv.includes('--stop')) { await hub('stop');console.log('已停止此配置指定的 HUB：'+hubHome);return; }
  const prepared=await prepare(dir);
  for(const role of ['kanban','editor']) {
    const tool=path.join(prepared.tools,role);
    await hub('dev','validate',tool);
    await hub('install',tool).catch(error=>{if(!String(error.stderr||error.stdout||error.message).includes('已安装'))throw error;});
    await hub('dev','link',tool);
  }
  await fs.writeFile(configFile,JSON.stringify({executable,hubHome},null,2));
  console.log('两份开发工具已登记。HUB_HOME：'+hubHome);
  if(process.argv.includes('--prepare-only'))return;
  const result=await hub('call','dev.kanban.app.open','--input','{}');
  if(result.status!=='ready')throw new Error('Kanban 未确认就绪');
  console.log('Kanban 已打开；双击关联页面节点将经 HUB 调用独立 HTML Editor。');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
