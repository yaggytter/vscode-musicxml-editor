// Checks what the Marketplace and the release workflow need before a version is tagged.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION_ID = 'AkihiroYAGASAKI.vscode-musicxml-editor';
const REQUIRED_FILES = ['LICENSE', 'README.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md'];
const MIN_ICON_SIZE = 128;
const PNG_SIGNATURE = '89504e470d0a1a0a';

const read = (path) => readFileSync(resolve(ROOT, path));

function iconProblems(icon) {
  if (typeof icon !== 'string' || !existsSync(resolve(ROOT, icon))) return ['package.json must name an existing icon'];
  const data = read(icon);
  if (data.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) return [`${icon} must be a PNG image`];
  const [width, height] = [data.readUInt32BE(16), data.readUInt32BE(20)];
  return Math.min(width, height) < MIN_ICON_SIZE ? [`${icon} is ${width}x${height}; the Marketplace needs ${MIN_ICON_SIZE}x${MIN_ICON_SIZE}`] : [];
}

const manifest = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const missing = REQUIRED_FILES.filter((path) => !existsSync(resolve(ROOT, path)));
const changelog = missing.includes('CHANGELOG.md') ? '' : read('CHANGELOG.md').toString();
const id = `${manifest.publisher}.${manifest.name}`;

const problems = [
  ...missing.map((path) => `Missing ${path}`),
  ...(id === EXTENSION_ID ? [] : [`The extension must be published as ${EXTENSION_ID}, not ${id}`]),
  ...(lock.version === manifest.version ? [] : [`package-lock.json is ${lock.version}, package.json is ${manifest.version}`]),
  ...(changelog.split('\n').some((line) => line.startsWith(`## ${manifest.version} `)) ? [] : [`CHANGELOG.md has no entry for ${manifest.version}`]),
  ...iconProblems(manifest.icon),
];

if (problems.length > 0) {
  console.error(['Release validation failed:', ...problems.map((problem) => `- ${problem}`)].join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Release validation passed: ${id} ${manifest.version}`);
}
