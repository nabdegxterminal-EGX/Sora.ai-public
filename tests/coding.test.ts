import { readFileSync } from 'fs';
import { parseFiles, safePath, howToRun, buildCodeMessages, MAX_FILES } from '../worker/coding';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. one fenced block per file, path on the first line
const reply = [
  'Here it is.',
  '```js',
  'src/app.js',
  'console.log("hi");',
  '```',
  '```css',
  'styles/main.css',
  'body { margin: 0; }',
  '```',
  'How to run it:',
  'open index.html',
].join('\n');
const files = parseFiles(reply);
check('two files are read', files.length === 2, files.length);
check('the first path is kept', files[0].path === 'src/app.js', files[0].path);
check('the path is not part of the code', !files[0].content.includes('src/app.js'), files[0].content.slice(0, 30));
check('the code is kept whole', files[0].content.includes('console.log("hi")'), files[0].content);
check('the second file is read too', files[1].path === 'styles/main.css' && files[1].content.includes('margin'), files[1].path);

// 2. a block with no path still becomes a file, named by what it looks like
const noPath = parseFiles('```html\n<!doctype html><h1>hi</h1>\n```');
check('a block with no path gets a name', noPath.length === 1 && noPath[0].path === 'file-1.html', noPath[0]?.path);

// 3. a JSON answer is accepted too
const asJson = parseFiles(JSON.stringify([{ path: 'a/b.py', content: 'print(1)' }]));
check('a JSON list of files is read', asJson.length === 1 && asJson[0].path === 'a/b.py', asJson[0]?.path);

// 4. paths cannot climb out
check('a climbing path is flattened', safePath('../../etc/passwd') === 'etc/passwd', safePath('../../etc/passwd'));
check('an absolute path loses its root', safePath('/etc/hosts') === 'etc/hosts', safePath('/etc/hosts'));
check('an empty path has a fallback', safePath('') === 'file.txt', safePath(''));

// 5. the instructions say write it all, and never claim it ran
const msgs = buildCodeMessages('a todo app', 'Arabic').map((m) => m.content).join('\n');
check('it is told to write whole files', /every file in full/i.test(msgs), 'full');
check('it is told not to claim it ran', /Never claim you ran it/i.test(msgs), 'honest');
check('the path goes on the first line', /path alone on the first line/i.test(msgs), 'path');
check('the answer language is passed', /Arabic/.test(msgs), 'language');

// 6. the how-to-run section is pulled out on its own
check('how to run is found', howToRun(reply).includes('open index.html'), howToRun(reply));
check('no how-to-run means an empty string', howToRun('just code') === '', 'empty');

// 7. the cap and the route
check('the file count is capped', parseFiles(Array.from({ length: 20 }, (_, i) => '```js\nf' + i + '.js\nx\n```').join('\n')).length === MAX_FILES, 'cap');
const worker = readFileSync('worker/index.ts', 'utf8');
check('the route is wired', /pathname\.startsWith\('\/api\/code'\)/.test(worker), 'route');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
