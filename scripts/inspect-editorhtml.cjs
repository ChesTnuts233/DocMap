const fs=require('node:fs/promises');
const {decode,MAX_ZIP}=require('../electron/editorhtml.cjs');
async function inspect(file){
  if(!file)throw new Error('用法：node scripts/inspect-editorhtml.cjs <工程.editorhtml>');
  if((await fs.stat(file)).size>MAX_ZIP)throw new Error('工程包超过 64 MB。');
  const project=decode(await fs.readFile(file));
  return {format:'editorhtml',name:project.name,entryId:project.entryId,pages:project.nodes.length,relations:project.links.length,sourceFiles:Object.keys(project.sources).length,nodes:project.nodes.map(node=>({id:node.id,name:node.name,parentId:node.parentId})),links:project.links};
}
if(require.main===module)inspect(process.argv[2]).then(result=>{console.log('PASS ZIP、文件清单、SHA-256、页面工程和节点关系校验通过。');console.log(JSON.stringify(result,null,2));}).catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={inspect};
