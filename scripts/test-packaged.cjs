const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const executable = process.env.STUDIO_EXECUTABLE || require('./build-plan.cjs').packagedExecutable(root);
if (!fs.existsSync(executable)) throw new Error('请先运行 npm run build:win（Windows）或 npm run build:mac（Mac）。');
fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
let report = '打包应用验证：' + new Date().toISOString() + '\n程序：' + executable + '\n';
for (const file of ['electron.e2e.cjs', 'workflows.e2e.cjs', 'desktop.e2e.cjs', 'homepage.e2e.cjs', 'interaction.e2e.cjs', 'design.e2e.cjs', 'archive.e2e.cjs', 'selection.e2e.cjs', 'live-preview.e2e.cjs']) {
  console.log('正在验证打包应用：' + file);
  const result = spawnSync(process.execPath, [path.join(root, 'tests', file)], { cwd: root, env: { ...process.env, STUDIO_EXECUTABLE: executable }, encoding: 'utf8', windowsHide: true, timeout: 360000 });
  const output = (result.stdout || '') + (result.stderr || ''); process.stdout.write(output);
  report += '\n' + file + '\n' + output + '\nexit=' + result.status + '\n';
  fs.writeFileSync(path.join(root, 'test-results/packaged-report.txt'), report);
  if (result.error || result.status !== 0) { process.exitCode = 1; if (result.error) console.error(result.error); break; }
}
