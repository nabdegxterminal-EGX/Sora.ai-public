import { readFileSync } from 'fs';
import {
  PHOTO_MAX_BYTES,
  PHOTO_EDITS_PER_DAY,
  PHOTO_NOT_ON,
  PHOTO_TOO_BIG,
  PHOTO_UNAVAILABLE,
  PHOTO_DAY_LIMIT,
  PHOTO_NOT_A_PICTURE,
  PHOTO_EDITS,
  PHOTO_OP_NAMES,
  photoKeys,
  signParams,
  uploadEndpoint,
  downloadEndpoint,
  basicAuth,
  transformationFor,
  countsFor,
  photoPublicId,
  photoByteSize,
  base64Payload,
  mimeOf,
} from '../worker/cloudinary';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the deployment either holds the three values or it does not
check('a deployment with no cloudinary values is not ready', photoKeys({}).ready === false);
check('a half-filled deployment is not ready', photoKeys({ CLOUDINARY_CLOUD_NAME: 'example-cloud' }).ready === false);
check('placeholder values are refused', photoKeys({ CLOUDINARY_CLOUD_NAME: 'MY_CLOUD', CLOUDINARY_API_KEY: '123', CLOUDINARY_API_SECRET: 'abcdefghijklmnop' }).ready === false);
check('a full set of values is ready', photoKeys({ CLOUDINARY_CLOUD_NAME: 'example-cloud', CLOUDINARY_API_KEY: '123456789012345', CLOUDINARY_API_SECRET: 'abcdefghijklmnopq' }).ready === true);

// 2. the signature: sorted, no file, no key
(async () => {
  const a = await signParams({ timestamp: '1797000000', type: 'authenticated', public_id: 'p1' }, 'secret');
  const b = await signParams({ public_id: 'p1', type: 'authenticated', timestamp: '1797000000' }, 'secret');
  check('the signature does not depend on the order the fields were set', a === b, { a, b });
  const withFile = await signParams({ timestamp: '1', file: 'data:image/png;base64,AAA', api_key: 'k' } as any, 'secret');
  const withoutFile = await signParams({ timestamp: '1' }, 'secret');
  check('the file and the key are left out of the signature', withFile === withoutFile, { withFile, withoutFile });
  const other = await signParams({ timestamp: '1797000000', type: 'authenticated', public_id: 'p1' }, 'secret2');
  check('a different secret signs differently', a !== other);
  check('the signature is a sha1 hex string', /^[0-9a-f]{40}$/.test(a), a);

  // 3. the two endpoints
  check('the upload endpoint is the image upload for the cloud', uploadEndpoint('example-cloud') === 'https://api.cloudinary.com/v1_1/example-cloud/image/upload');
  const down = downloadEndpoint('example-cloud', 'sora-photo-abc-1', 'png', 'e_background_removal');
  check('the edited picture comes back through the admin download', down.startsWith('https://api.cloudinary.com/v1_1/example-cloud/image/download?'), down);
  check('the download asks for an authenticated asset', /type=authenticated/.test(down), down);
  check('the download carries the transformation', /transformation=e_background_removal/.test(down), down);
  check('the key and secret travel in a basic header', basicAuth('k', 's') === 'Basic ' + btoa('k:s'));

  // 4. the edits we offer
  check('removing a background is the published effect', transformationFor('remove-bg') === 'e_background_removal');
  check('removing a background costs 75 counts', countsFor('remove-bg') === 75, countsFor('remove-bg'));
  check('an unknown edit is refused', transformationFor('make-it-a-cat') === null);
  check('a crop needs a size', transformationFor('crop') === null);
  check('a crop with a size becomes a fill', transformationFor('crop', { width: 800, height: 600 }) === 'c_fill,w_800,h_600');
  check('an absurd crop is refused', transformationFor('crop', { width: 99999, height: 10 }) === null);
  check('every listed edit has a transformation', PHOTO_OP_NAMES.every((op) => !!transformationFor(op)), PHOTO_OP_NAMES);
  check('every listed edit has a cost', PHOTO_OP_NAMES.every((op) => countsFor(op) > 0));

  // 5. the guard rails
  check('the ceiling is the free plan 10 MB', PHOTO_MAX_BYTES === 10 * 1024 * 1024, PHOTO_MAX_BYTES);
  check('a base64 string of 4 chars is 3 bytes', photoByteSize('AAAA') === 3, photoByteSize('AAAA'));
  check('padding is taken off the count', photoByteSize('AAA=') === 2, photoByteSize('AAA='));
  check('a data uri is measured without its head', photoByteSize('data:image/png;base64,AAAA') === 3);
  check('the payload drops the data uri head', base64Payload('data:image/png;base64,AAAA') === 'AAAA');
  check('a bare string is its own payload', base64Payload('AAAA') === 'AAAA');
  check('the mime comes from the data uri', mimeOf('data:image/webp;base64,AAAA') === 'image/webp');
  check('an odd mime falls back to png', mimeOf('data:text/html;base64,AAAA') === 'image/png');
  const pid = photoPublicId('test-account-id-000001', 1797000000);
  check('the public id is a digest, not the account id', /^sora-photo-[0-9a-f]{8}-\d+$/.test(pid), pid);
  check('the public id carries no part of the account id', !pid.includes('test-account'), pid);
  check('the same account always hashes the same way', photoPublicId('test-account-id-000001', 1) === photoPublicId('test-account-id-000001', 2).replace('-2', '-1'));

  // 6. what he is told
  for (const line of [PHOTO_NOT_ON, PHOTO_TOO_BIG, PHOTO_UNAVAILABLE, PHOTO_DAY_LIMIT, PHOTO_NOT_A_PICTURE]) {
    check('no vendor name reaches him: ' + line.slice(0, 22), !/cloudinary|groq|nvidia/i.test(line), line);
  }
  check('the size line names the real ceiling', /10 MB/.test(PHOTO_TOO_BIG), PHOTO_TOO_BIG);
  check('the daily line says when it comes back', /tomorrow/i.test(PHOTO_DAY_LIMIT), PHOTO_DAY_LIMIT);
  check('the daily allowance is small and finite', PHOTO_EDITS_PER_DAY > 0 && PHOTO_EDITS_PER_DAY <= 100, PHOTO_EDITS_PER_DAY);

  // 7. the worker and the screen are wired to it
  const worker = readFileSync('worker/index.ts', 'utf8');
  const view = readFileSync('src/components/ImagesView.tsx', 'utf8');
  check('there is an edit route', /pathname === '\/api\/photo\/edit' && req\.method === 'POST'/.test(worker));
  check('the route counts against a daily allowance', /photo-day', PHOTO_EDITS_PER_DAY/.test(worker));
  const photoModule = readFileSync('worker/cloudinary.ts', 'utf8');
  check('the size helper cannot be confused with the byte decoder already in the worker', /export function photoByteSize/.test(photoModule) && !/export function base64Bytes/.test(photoModule));
  check('the worker has exactly one base64Bytes, its own', (worker.match(/function base64Bytes/g) || []).length === 1, (worker.match(/function base64Bytes/g) || []).length);
  check('the edited picture always comes back as png so a removed background stays transparent', /const format = 'png'/.test(worker), /const format = .*/.exec(worker)?.[0]);
  check('the route checks the size before uploading', /photoByteSize\(data\)/.test(worker) && /PHOTO_MAX_BYTES/.test(worker));
  check('the upload is signed', /signParams\(params, k\.secret\)/.test(worker));
  check('the edited picture comes back with the key and secret', /Authorization: basicAuth\(k\.key, k\.secret\)/.test(worker));
  check('the original is destroyed after the edit', /image\/destroy/.test(worker));
  check('the secret never reaches the browser', !/CLOUDINARY_API_SECRET/.test(view) && !/api_secret/i.test(view));
  check('the web screen offers the edits', /PHOTO_OPS\.map/.test(view));
  check('the web screen states the 10 MB ceiling', /10 MB/.test(view));
  check('the web screen posts to the edit route', /fetch\('\/api\/photo\/edit'/.test(view));
  check('the edited picture is kept in his own pictures', /fetch\('\/api\/images', \{/.test(view));

  for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
  const failed = out.filter((r) => !r.ok).length;
  console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
  if (failed) process.exit(1);
})();
