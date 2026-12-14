// Builds worker/agent/extBundle.ts from the extension/ folder, which is what /agent/extension.zip
// serves. Run after changing anything in extension/: node scripts/build-ext.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const FILES = ['manifest.json', 'background.js', 'access.js', 'popup.html', 'popup.js', 'README.md'];
const root = process.cwd();
const missing = FILES.filter((f) => !existsSync(join(root, 'extension', f)));
if (missing.length) {
  console.error('missing extension files: ' + missing.join(', '));
  process.exit(1);
}

const zipPath = join('/tmp', `sora-ext-${process.pid}.zip`);
rmSync(zipPath, { force: true });
// -X drops extra attributes so the same files give the same bytes; the paths keep the extension/
// prefix, which is why the README says to pick the unzipped extension folder.
execFileSync('zip', ['-X', '-q', zipPath, ...FILES.map((f) => `extension/${f}`)], { cwd: root });

const b64 = readFileSync(zipPath).toString('base64');
rmSync(zipPath, { force: true });
const wrapped = b64.match(/.{1,72}/g).map((line) => `  '${line}'`).join(' +\n');
const out = `// Generated: base64 zip of the extension/ folder, served at /agent/extension.zip so a user can
// download, unzip, and load it unpacked. Regenerate after changing anything in extension/
// (node scripts/build-ext.mjs).

export const EXT_ZIP_BASE64 =
${wrapped};
`;
writeFileSync(join(root, 'worker', 'agent', 'extBundle.ts'), out);
console.log(`extBundle.ts written: ${FILES.length} files, ${b64.length} base64 chars`);
