import { readFileSync } from 'fs';
import {
  PDF_MAX_BYTES,
  PDF_CHUNK_CHARS,
  PDF_TOP_CHUNKS,
  PDF_MAX_PAGES,
  looksScanned,
  pageChunks,
  pageCitations,
  buildAskMessages,
  buildSummaryMessages,
  looksArabic,
  localizePageMarkers,
} from '../worker/pdf';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the ceiling is stated up front, and it is the same number the UI shows
check('the ceiling is 10 MB', PDF_MAX_BYTES === 10 * 1024 * 1024, PDF_MAX_BYTES);
check('a document is capped at 400 pages', PDF_MAX_PAGES === 400, PDF_MAX_PAGES);

// 2. every piece of text keeps the page it came from
const pages = [
  { page: 1, text: 'First page about the lease.' },
  { page: 2, text: 'Second page about the rent.' },
  { page: 3, text: '   ' },
];
const chunks = pageChunks(pages);
check('one chunk per short page', chunks.length === 2, chunks.length);
check('chunk 1 says page 1', chunks[0].page === 1, chunks[0].page);
check('chunk 2 says page 2', chunks[1].page === 2, chunks[1].page);
check('a blank page adds no chunk', !chunks.some((c) => c.page === 3), chunks.map((c) => c.page).join(','));

// 3. a long page splits, and every piece still says that page
const long = 'x'.repeat(PDF_CHUNK_CHARS * 2 + 50);
const split = pageChunks([{ page: 7, text: long }]);
check('a long page becomes several chunks', split.length === 3, split.length);
check('every piece of page 7 still says page 7', split.every((c) => c.page === 7), split.map((c) => c.page).join(','));

// 4. paragraphs are split on their own boundary, not mid-sentence when it can be helped
const para = 'a'.repeat(500) + '\n\n' + 'b'.repeat(500) + '\n\n' + 'c'.repeat(500);
const paraChunks = pageChunks([{ page: 4, text: para }]);
check('two paragraphs never share a chunk once they would overflow it', paraChunks.length === 3, paraChunks.length);
check('each paragraph stays whole in its own chunk', paraChunks.every((c) => c.text.length === 500), paraChunks.map((c) => c.text.length).join(','));
check('no chunk runs past the chunk size', paraChunks.every((c) => c.text.length <= PDF_CHUNK_CHARS), paraChunks.map((c) => c.text.length).join(','));
check('all three paragraphs survive', paraChunks.map((c) => c.text).join(' ').includes('ccc'), paraChunks.length);

// 4b. Arabic letters stored in their presentation shapes come back as ordinary letters
const shaped = pageChunks([{ page: 2, text: 'اﻟخطﺔ اﻟﻌﺎﻟمﺔ ﻟﻠﺴﻼﻣﺔ' }]);
check('presentation forms are normalised to base letters', shaped[0].text.includes('الخطة'), shaped[0].text);
check('a word he types finds the normalised page', shaped[0].text.includes('للسلامة'), shaped[0].text);

// 5. a scan is recognised as a scan, so the app can say OCR is needed
check('an empty document reads as a scan', looksScanned([{ page: 1, text: '' }, { page: 2, text: '  ' }]), 'empty');
check('a page of a few stray characters still reads as a scan', looksScanned([{ page: 1, text: 'ab' }]), 'tiny');
const realDoc = [
  { page: 1, text: 'Residential lease agreement between the landlord and the tenant for the flat on the third floor, signed in Cairo.' },
  { page: 2, text: 'The rent is four thousand Egyptian pounds each month, paid on the first day, and the deposit is two months.' },
];
check('a real text document does not read as a scan', !looksScanned(realDoc), 'real');
check('one text page among scans still reads as a scan', looksScanned([realDoc[0], { page: 3, text: '' }, { page: 4, text: '' }, { page: 5, text: '' }]), 'mixed');

// 6. the pages behind an answer are listed once each, in order
check('citations are unique and sorted', JSON.stringify(pageCitations([{ page: 5 }, { page: 2 }, { page: 5 }])) === '[2,5]', pageCitations([{ page: 5 }, { page: 2 }]));

// 7. the question is answered from the excerpts, with pages, in the question's language
const top = pageChunks([{ page: 3, text: 'الإيجار ٤٠٠٠ جنيه شهريًا.' }, { page: 9, text: 'The deposit is two months.' }]);
const ask = buildAskMessages('lease.pdf', top, 'كام الإيجار؟');
const askText = ask.map((m) => m.content).join('\n');
check('the excerpts carry their page markers', /\[page 3\]/.test(askText) && /\[page 9\]/.test(askText), 'markers');
check('the model is told to name the page in Arabic', /صفحة/.test(askText), 'arabic page rule');
check('the model is told to name the page in English too', /\(page 4\)/.test(askText), 'english page rule');
check('the model must not invent anything', /never invent/i.test(askText), 'no invention');
check('the question itself is passed through', askText.includes('كام الإيجار؟'), 'question');
check('the document name is passed through', askText.includes('lease.pdf'), 'name');

// 8. the summary is written in the language he asked for, with a page per point
const sumAr = buildSummaryMessages('عقد.pdf', top, true).map((m) => m.content).join('\n');
const sumEn = buildSummaryMessages('lease.pdf', top, false).map((m) => m.content).join('\n');
check('an Arabic summary is asked for in Arabic', /اكتب الملخص بالعربية/.test(sumAr), 'ar');
check('an English summary is asked for in English', /Write the summary in English/.test(sumEn), 'en');
check('every summary point must name its page', /page/.test(sumEn) && /صفحة/.test(sumAr), 'pages');
check('the summary sees the whole document, not the closest chunks', /whole|start to end/i.test(readFileSync('worker/pdf.ts', 'utf8')), 'sampling');

// 9. the file never leaves the device: only text is accepted, never a file upload
const src = readFileSync('worker/pdf.ts', 'utf8');
check('no upload is accepted on the server', !/formData\(|arrayBuffer\(\)|File\b/.test(src), 'no file handling');
check('the route is wired', /pathname\.startsWith\('\/api\/pdf\/'\)/.test(readFileSync('worker/index.ts', 'utf8')), 'wired');
check('the library is per account', /doc_id = \?1 AND user_id = \?2/.test(src) && /WHERE id = \?1 AND user_id = \?2/.test(src), 'scoped');
check('a document is capped so one file cannot fill the database', /PDF_MAX_CHARS/.test(src), 'cap');
check('the top excerpts are a fixed small number', PDF_TOP_CHUNKS === 6, PDF_TOP_CHUNKS);

// 10. an Arabic answer names its pages in Arabic
check('an Arabic answer is recognised', looksArabic('موضوع الدليل هو تقديم منهجية موحدة'), 'ar');
check('an English answer is not', !looksArabic('The paper proposes the Transformer'), 'en');
check('(page 13) inside an Arabic answer becomes (صفحة 13)', localizePageMarkers('مصر (page 13).', true) === 'مصر (صفحة 13).', localizePageMarkers('مصر (page 13).', true));
check('two pages in one bracket become one Arabic bracket', localizePageMarkers('المواءمة (page 9, page 25).', true) === 'المواءمة (صفحة 9، 25).', localizePageMarkers('المواءمة (page 9, page 25).', true));
check('a plain page list keeps its numbers', localizePageMarkers('انظر (pages 5, 9, 13).', true) === 'انظر (صفحة 5, 9, 13).', localizePageMarkers('انظر (pages 5, 9, 13).', true));
check('an English answer is left alone', localizePageMarkers('It solves it (page 2).', false) === 'It solves it (page 2).', 'en untouched');
check('the prompt tells the model the Arabic marker', /صفحة 4\) with the Arabic word/.test(buildAskMessages('x', top, 'q').map((m) => m.content).join(' ')), 'prompt');
check('the answer really goes through it', /localizePageMarkers\(result\.reply/.test(readFileSync('worker/pdf.ts', 'utf8')), 'wired');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
