const path = require('node:path');
const crypto = require('node:crypto');
const { atomicWrite, validateProject, readProject } = require('./storage.cjs');
// Canvas 是目录的唯一写入者。Editor 自己写页面，目录操作均经 HUB。
function editorLibrary(channel, directory) {
  const invoke = (method, ...args) => channel.call('invoke', { capability: 'dev.docmap.canvas.library', input: { method, args } });
  const library = Object.fromEntries(['list', 'links', 'find', 'register', 'rename', 'move', 'remove', 'connect', 'disconnect'].map(method => [method, (...args) => invoke(method, ...args)]));
  library.create = async (project, parentId = null) => {
    const valid = validateProject(project);
    if (parentId) await library.find(parentId);
    const file = path.join(directory, 'pages', crypto.randomUUID() + '.studio.json');
    await atomicWrite(file, JSON.stringify(valid));
    const node = await library.register(file, valid.name, parentId);
    return { node, ...await readProject(file) };
  };
  return library;
}
module.exports = { editorLibrary };
