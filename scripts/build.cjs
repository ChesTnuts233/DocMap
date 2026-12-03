const path = require('node:path');
require('./build-views.cjs').buildViews();
const { buildPlan, canvasBuildConfig } = require('./build-plan.cjs');
const plan = buildPlan(process.argv.slice(2));
if (plan.platform === 'darwin' && process.platform !== 'darwin') {
  console.error('Mac 安装包需要在 macOS 上构建。请把源码包放到 Mac，运行 npm ci，再运行 npm run build:mac 或 npm run build:canvas:mac。');
  process.exit(1);
}
process.env.ELECTRON_BUILDER_CACHE = path.resolve(__dirname, '../.build-cache');
process.env.CSC_IDENTITY_AUTO_DISCOVERY ??= 'false';
require('./icon.cjs');
const { build, Platform, Arch } = require('electron-builder');
const platform = plan.platform === 'darwin' ? Platform.MAC : Platform.WINDOWS;
const baseConfig = plan.target === 'canvas' ? canvasBuildConfig() : {};
const config = plan.platform === 'win32' && process.platform === 'win32' ? { ...baseConfig, electronDist: 'node_modules/electron/dist' } : baseConfig;
build({ projectDir: path.resolve(__dirname, '..'), targets: platform.createTarget(plan.formats, ...plan.archs.map(arch => Arch[arch])), config, publish: 'never' }).then(files => { console.log('构建产物：\n' + files.join('\n')); }).catch(error => { console.error(error); process.exitCode = 1; });
