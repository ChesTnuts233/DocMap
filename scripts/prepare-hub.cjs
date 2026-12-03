const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { stripTypeScriptTypes } = require('node:module');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
async function vendorSdk(source) {
  const out = path.join(root, 'hub/sdk'); await fs.mkdir(out, { recursive: true });
  const hashes = {};
  for (const name of ['index', 'tcp']) {
    const text = await fs.readFile(path.join(source, 'sdks/typescript/src', name + '.ts'), 'utf8');
    hashes[name + '.ts'] = crypto.createHash('sha256').update(text).digest('hex');
    await fs.writeFile(path.join(out, name + '.mjs'), '// 来自 HUB TypeScript SDK；见 SOURCE.json 和 LICENSE。' + String.fromCharCode(10) + stripTypeScriptTypes(text).replaceAll('./tcp.ts', './tcp.mjs').replaceAll('./index.ts', './index.mjs'));
  }
  await fs.copyFile(path.join(source, 'LICENSE'), path.join(out, 'LICENSE'));
  await fs.writeFile(path.join(out, 'SOURCE.json'), JSON.stringify({ source: 'HUB/sdks/typescript/src', transform: 'node:module.stripTypeScriptTypes (strip), .ts -> .mjs', sha256: hashes }, null, 2));
}
async function prepare(directory, options = {}) {
  const data = path.join(directory, 'data'), exchange = path.join(directory, 'exchange');
  await fs.mkdir(exchange, { recursive: true });
  for (const role of ['kanban', 'editor']) {
    const dest = path.join(directory, 'tools', role); await fs.mkdir(dest, { recursive: true });
    await fs.cp(path.join(root, 'hub', role), dest, { recursive: true });
    const config = { data, exchange, electron: require('electron'), test: Boolean(options.test), debugPort: options.test ? options[role + 'Port'] : undefined, inspectPort: options.test ? options[role + 'InspectPort'] : undefined };
    await fs.writeFile(path.join(dest, 'provider.mjs'), 'import { start } from ' + JSON.stringify(pathToFileURL(path.join(root, 'hub/provider.mjs')).href) + '; await start(' + JSON.stringify(role) + ',' + JSON.stringify(config) + ');');
  }
  return { data, exchange, tools: path.join(directory, 'tools') };
}
if (require.main === module) (async () => {
  if (process.argv.includes('--sdk')) await vendorSdk(path.resolve(process.argv[process.argv.indexOf('--sdk') + 1]));
  const dir = path.resolve(process.argv[2] || '.runtime-test/kanban-hub-dev');
  console.log(JSON.stringify(await prepare(dir), null, 2));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { prepare, vendorSdk };
