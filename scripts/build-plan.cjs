const path = require('node:path');
function buildPlan(args, host = process.platform, hostArch = process.arch) {
  const allowed = new Set(['--canvas', '--win', '--mac', '--arm64', '--x64', '--all']);
  if (args.some(arg => !allowed.has(arg)) || (args.includes('--win') && args.includes('--mac'))) throw new Error('构建参数无效。使用 --win 或 --mac，以及可选的 --canvas / --arm64 / --x64 / --all。');
  const canvas = args.includes('--canvas');
  const platform = args.includes('--win') ? 'win32' : args.includes('--mac') ? 'darwin' : host;
  if (!['win32', 'darwin'].includes(platform)) throw new Error('目前仅支持 Windows 和 macOS 构建。');
  if (args.filter(arg => ['--arm64', '--x64', '--all'].includes(arg)).length > 1) throw new Error('请只选择一个架构参数。');
  const archs = args.includes('--all') ? ['arm64', 'x64'] : [args.includes('--arm64') ? 'arm64' : args.includes('--x64') ? 'x64' : platform === 'win32' ? 'x64' : hostArch];
  if (archs.some(arch => !['arm64', 'x64'].includes(arch)) || (platform === 'win32' && archs.some(arch => arch !== 'x64'))) throw new Error('Windows 版仅支持 x64；macOS 版支持 arm64 和 x64。');
  return canvas ? { platform, archs, formats: platform === 'darwin' ? ['dmg', 'zip'] : ['nsis'], target: 'canvas' } : { platform, archs, formats: platform === 'darwin' ? ['dmg', 'zip'] : ['nsis'] };
}
function packagedExecutable(root, platform = process.platform, arch = process.arch, target = 'studio') {
  if (target === 'canvas') {
    if (platform === 'win32') return path.join(root, 'release/canvas/win-unpacked/DocMap.exe');
    if (platform === 'darwin') return path.join(root, arch === 'arm64' ? 'release/canvas/mac-arm64' : 'release/canvas/mac', 'DocMap.app/Contents/MacOS/DocMap');
    throw new Error('打包应用验证仅支持 Windows 和 macOS。');
  }
  if (platform === 'win32') return path.join(root, 'release/win-unpacked/HTML Studio.exe');
  if (platform === 'darwin') return path.join(root, arch === 'arm64' ? 'release/mac-arm64' : 'release/mac', 'HTML Studio.app/Contents/MacOS/HTML Studio');
  throw new Error('打包应用验证仅支持 Windows 和 macOS。');
}
function canvasBuildConfig() {
  return {
    appId: 'dev.docmap.canvas',
    productName: 'DocMap',
    extraMetadata: {
      name: 'docmap',
      main: 'electron/canvas-main.cjs',
      description: 'DocMap 思维导图'
    },
    directories: {
      output: 'release/canvas',
      buildResources: 'assets'
    },
    files: ['electron/**/*', 'renderer/**/*', 'assets/**/*', 'package.json', '!**/*.map'],
    asar: true,
    win: {
      target: [{ target: 'nsis', arch: ['x64'] }],
      icon: 'assets/icon.ico'
    },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowElevation: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      deleteAppDataOnUninstall: false,
      runAfterFinish: false,
      artifactName: 'DocMap-Setup-${version}-${arch}.exe'
    },
    mac: {
      target: ['dmg', 'zip'],
      category: 'public.app-category.productivity',
      icon: 'assets/icon.icns',
      minimumSystemVersion: '12.0',
      hardenedRuntime: true,
      entitlements: 'assets/entitlements.mac.plist',
      entitlementsInherit: 'assets/entitlements.mac.plist',
      artifactName: 'DocMap-${version}-${arch}.${ext}'
    },
    dmg: {
      title: 'DocMap ${version}',
      contents: [
        { x: 130, y: 220 },
        { x: 410, y: 220, type: 'link', path: '/Applications' }
      ]
    }
  };
}
module.exports = { buildPlan, packagedExecutable, canvasBuildConfig };
