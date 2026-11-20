const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicWrite, validateProject, readProject } = require('./storage.cjs');
class PageLibrary {
  constructor(directory) { this.directory=directory; this.file=path.join(directory,'page-library.json'); this.queue=Promise.resolve(); }
  async read() {
    let value; try { value=JSON.parse(await fs.readFile(this.file,'utf8')); } catch(error) { if(error.code==='ENOENT')return {version:1,nodes:[]}; throw new Error('页面目录损坏，已停止修改，请保留原文件以便恢复。'); }
    if(value.version!==1||!Array.isArray(value.nodes)||value.nodes.length>5000)throw new Error('页面目录格式无效。');
    const ids=new Set();const paths=new Set();
    for(const node of value.nodes){if(typeof node.id!=='string'||ids.has(node.id)||typeof node.name!=='string'||typeof node.path!=='string'||!path.isAbsolute(node.path)||paths.has(this.pathKey(node.path)))throw new Error('页面目录包含无效或重复节点。');ids.add(node.id);paths.add(this.pathKey(node.path));}
    for(const node of value.nodes){let current=node;const seen=new Set([node.id]);while(current.parentId){if(seen.has(current.parentId)||!ids.has(current.parentId))throw new Error('页面目录层级无效。');seen.add(current.parentId);current=value.nodes.find(n=>n.id===current.parentId);}}
    return value;
  }
  pathKey(file){const normalized=path.resolve(file);return process.platform==='win32'?normalized.toLowerCase():normalized;}
  mutate(fn){const job=this.queue.catch(()=>{}).then(async()=>{const value=await this.read();const result=await fn(value);await atomicWrite(this.file,JSON.stringify(value,null,2),true);return result;});this.queue=job;return job;}
  async list(){await this.queue.catch(()=>{});const value=await this.read();return Promise.all(value.nodes.map(async node=>({...node,missing:!await fs.stat(node.path).then(s=>s.isFile()).catch(()=>false)})));}
  register(file,name,parentId=null){return this.mutate(value=>{
    let node=value.nodes.find(n=>this.pathKey(n.path)===this.pathKey(file));
    if(!node){if(parentId&&!value.nodes.some(n=>n.id===parentId))throw new Error('上级页面已不存在。');node={id:crypto.randomUUID(),name:String(name||'未命名页面').slice(0,100),path:path.resolve(file),parentId,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),alias:false};value.nodes.push(node);}
    else{if(!node.alias)node.name=String(name||node.name).slice(0,100);node.updatedAt=new Date().toISOString();}
    return {...node};
  });}
  async create(project,parentId=null){
    const valid=validateProject(project);const file=path.join(this.directory,'pages',crypto.randomUUID()+'.studio.json');
    // 先验证父级再落盘；注册失败时保留页面文件，不冒险删除用户内容。
    const value=await this.read();if(parentId&&!value.nodes.some(n=>n.id===parentId))throw new Error('上级页面已不存在。');
    await atomicWrite(file,JSON.stringify(valid,null,2));const node=await this.register(file,valid.name,parentId);return {node,...await readProject(file)};
  }
  rename(id,name){return this.mutate(value=>{const node=value.nodes.find(n=>n.id===id);if(!node)throw new Error('页面已不存在。');if(typeof name!=='string'||!name.trim())throw new Error('请填写节点名称。');node.name=name.trim().slice(0,100);node.alias=true;return {...node};});}
  move(id,parentId){return this.mutate(value=>{
    const node=value.nodes.find(n=>n.id===id);if(!node)throw new Error('页面已不存在。');let current=parentId;
    while(current){if(current===id)throw new Error('不能将页面移入自己或自己的子页面。');const parent=value.nodes.find(n=>n.id===current);if(!parent)throw new Error('上级页面已不存在。');current=parent.parentId;}
    node.parentId=parentId||null;return {...node};
  });}
  remove(id){return this.mutate(value=>{const node=value.nodes.find(n=>n.id===id);if(!node)throw new Error('页面已不存在。');for(const child of value.nodes)if(child.parentId===id)child.parentId=node.parentId;value.nodes=value.nodes.filter(n=>n.id!==id);return true;});}
  async find(id){await this.queue.catch(()=>{});const node=(await this.read()).nodes.find(n=>n.id===id);if(!node)throw new Error('页面不在目录中。');return node;}
  async migrateRecent(recent){if(await fs.stat(this.file).then(()=>true).catch(()=>false))return;for(const item of recent){if(typeof item.path==='string'&&path.isAbsolute(item.path))await this.register(item.path,item.name);}if(!recent.length)await this.mutate(()=>true);}
}
module.exports={PageLibrary};
