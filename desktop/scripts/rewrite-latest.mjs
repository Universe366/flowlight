// 把 electron-builder 生成的 latest.yml 指向带界面的 Flowlight 安装器，
// 这样应用内自动更新（electron-updater）下载并启动的也是美观的 WPF 安装界面，
// 而不是 electron-builder 生成的标准 NSIS 向导（该文件仍会构建用于生成最新版本元数据，但不再发布）。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const version = pkg.version;
const installerName = `flowlight-installer-${version}.exe`;
const installerPath = path.join(desktop, 'release', installerName);
const latestPath = path.join(desktop, 'release', 'latest.yml');

if (!fs.existsSync(installerPath)) {
  console.error(`找不到界面安装器：${installerPath}（先运行 npm run build:installer-ui）`);
  process.exit(1);
}
if (!fs.existsSync(latestPath)) {
  console.error(`找不到 latest.yml：${latestPath}（先运行 npm run pack）`);
  process.exit(1);
}

const buffer = fs.readFileSync(installerPath);
const sha512 = crypto.createHash('sha512').update(buffer).digest('base64');
const size = buffer.length;
const previous = fs.readFileSync(latestPath, 'utf8');
const releaseDate = /^releaseDate:\s*(.+)$/m.exec(previous)?.[1] || `'${new Date().toISOString()}'`;
const content = [
  `version: ${version}`,
  'files:',
  `  - url: ${installerName}`,
  `    sha512: ${sha512}`,
  `    size: ${size}`,
  `path: ${installerName}`,
  `sha512: ${sha512}`,
  `releaseDate: ${releaseDate}`,
  ''
].join('\n');
fs.writeFileSync(latestPath, content, 'utf8');
console.log(`[latest] 自动更新已指向 ${installerName} (${size} bytes)`);
