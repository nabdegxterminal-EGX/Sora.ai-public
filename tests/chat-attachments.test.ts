import { readFileSync } from 'fs';
import { buildAttachmentContext } from '../src/server/attachments';
import { isPdfFile } from '../src/components/AttachmentTray';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. an image goes to the vision path and is named for engines that cannot see it
const withImage = buildAttachmentContext([
  { id: '1', name: 'photo.jpg', mimeType: 'image/jpeg', kind: 'image', image: { mimeType: 'image/jpeg', data: 'AAAA' } } as any,
]);
check('an image becomes an image part', withImage.images.length === 1, withImage.images);
check('and is named in the note', /photo\.jpg/.test(withImage.imageNote), withImage.imageNote);

// 2. a document with text becomes a fenced block
const withText = buildAttachmentContext([
  { id: '2', name: 'notes.txt', mimeType: 'text/plain', kind: 'file', text: 'hello from the file' } as any,
]);
check('a document\'s text reaches the model', /hello from the file/.test(withText.text), withText.text);
check('and it is labelled with its name', /notes\.txt/.test(withText.text), withText.text);

// 3. a file that could not be read is said out loud, not dropped
const unreadable = buildAttachmentContext([
  { id: '3', name: 'scan.pdf', mimeType: 'application/pdf', kind: 'file' } as any,
]);
check('an unreadable file is reported', /could not be read: scan\.pdf/.test(unreadable.imageNote), unreadable.imageNote);
check('and the model is told what to ask for', /ask for it as text or a screenshot/.test(unreadable.imageNote), unreadable.imageNote);

// 4. PDFs are detected, and their pages are read in the browser
check('a .pdf name is a pdf', isPdfFile({ name: 'report.pdf' }) === true, 'name');
check('the pdf mime type is a pdf', isPdfFile({ name: 'blob', type: 'application/pdf' }) === true, 'type');
check('a text file is not a pdf', isPdfFile({ name: 'notes.txt', type: 'text/plain' }) === false, 'txt');
const tray = readFileSync('src/components/AttachmentTray.tsx', 'utf8');
check('the browser extracts pdf text', /export async function pdfText/.test(tray) && /getTextContent\(\)/.test(tray), 'pdf.js');
check('the pdf text is what gets attached', /else if \(kind === 'file' && isPdfFile\(file\)\)/.test(tray), 'wired');
check('a scan with no text is explained', /the pages had no readable text/.test(tray), 'scan');
check('the file itself is never sent anywhere', !/FormData|XMLHttpRequest/.test(tray), 'local only');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
