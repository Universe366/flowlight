import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const extManifest = JSON.parse(
  fs.readFileSync(path.resolve(desktop, '../shizi-extension/manifest.json'), 'utf8')
);

const desktopVersion = pkg.version;
const extVersion = extManifest.version;
// tag 必须跟桌面版本号走（v0.37.x）；用插件版本会让 GitHub 按 semver
// 把旧插件版本当成 Latest，自动更新读错 feed。
const tag = `v${desktopVersion}`;

function section(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().startsWith(`## ${version}`));
  if (start < 0) return '';
  let end = lines.findIndex((line, index) => index > start && /^##\s+/.test(line));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

const desktopBody = section(fs.readFileSync(path.join(desktop, 'CHANGELOG.md'), 'utf8'), desktopVersion);
if (!desktopBody) {
  console.error(`桌面端 CHANGELOG.md 里找不到版本 ${desktopVersion}`);
  process.exit(1);
}
const extensionBody = section(
  fs.readFileSync(path.resolve(desktop, '../shizi-extension/CHANGELOG.md'), 'utf8'),
  extVersion
);

const outDir = path.join(desktop, 'release');
fs.mkdirSync(outDir, { recursive: true });
const notesFile = path.join(outDir, 'release-notes.md');
fs.writeFileSync(
  notesFile,
  [
    `# 桌面端 ${desktopVersion} + 插件 ${extVersion}`,
    '',
    `## 桌面端 ${desktopVersion}`,
    '',
    desktopBody,
    '',
    `## 浏览器插件 v${extVersion}`,
    '',
    extensionBody || '- 插件代码无功能变更。',
    '',
    '## 安装',
    '',
    '### 桌面端',
    `- 安装版（推荐）：下载 \`flowlight-installer-${desktopVersion}.exe\`，浅色液态玻璃安装器；应用内自动更新也使用它。`,
    `- 内层安装包：\`liuguang-setup-${desktopVersion}.exe\`（标准 NSIS 向导，供界面安装器内部使用，一般不需要手动下载）。`,
    `- 绿色版：下载 \`liuguang-${desktopVersion}-win-x64-green.zip\`，解压后双击 \`流光.exe\`。`,
    '- 数据默认在 `<安装目录>\\data`（安装目录不可写时回退用户目录；旧版 `bsub-desktop` 首次启动自动迁移）；卸载页默认彻底清理，取消勾选才保留个人数据。',
    '- 未签名，首次运行可能被 SmartScreen 拦截，选择「更多信息 → 仍要运行」。',
    '- 自动更新只对安装版有效，并依赖本 Release 的 `latest.yml`；绿色版请手动替换。',
    '',
    '### 浏览器插件',
    `- 下载 \`liuguang-extension-v${extVersion}.zip\`，解压。`,
    '- 打开 `chrome://extensions` 或 `edge://extensions`，开启开发者模式，加载解压后的 `shizi-extension/` 目录。',
    '- 更新后请在扩展页点刷新，并刷新所有已打开的 B 站页面。',
    ''
  ].join('\n'),
  'utf8'
);

console.log(`tag=${tag}`);
console.log(`desktop=${desktopVersion} extension=${extVersion}`);
console.log(`notes=${path.relative(desktop, notesFile)}`);
console.log(
  `assets=release/flowlight-installer-${desktopVersion}.exe release/liuguang-setup-${desktopVersion}.exe release/latest.yml ` +
    `release/liuguang-${desktopVersion}-win-x64-green.zip ` +
    `release/liuguang-extension-v${extVersion}.zip`
);
console.log('\n--- release notes ---\n');
console.log(desktopBody);
if (extensionBody) console.log(`\n[插件]\n${extensionBody}`);
