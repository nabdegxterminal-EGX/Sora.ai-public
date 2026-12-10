// Publishes the newest Android build as the site's download. The version comes from the same
// Gradle file the APK is built from, so the page and the binary can never disagree.
import { readFileSync, writeFileSync, copyFileSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const gradlePath = process.env.GRADLE_FILE || 'android/app/build.gradle.kts';
const apkPath = process.env.APK_FILE || '';

// APK_FILE is required: a default path once pointed at a stale copy in this checkout, so the
// metadata said one version while the served binary was an older one. Refuse to guess.
if (!apkPath) {
  console.error('Set APK_FILE to the exact APK the build just produced.');
  process.exit(1);
}
if (!existsSync(apkPath)) {
  console.error(`No APK at ${apkPath}. Build it first.`);
  process.exit(1);
}

const gradle = readFileSync(gradlePath, 'utf8');
const version = /versionName\s*=\s*"([^"]+)"/.exec(gradle)?.[1];
const versionCode = Number(/versionCode\s*=\s*(\d+)/.exec(gradle)?.[1] || 0);
if (!version) {
  console.error('Could not read versionName from ' + gradlePath);
  process.exit(1);
}

const bytes = readFileSync(apkPath);
copyFileSync(apkPath, 'public/sora-android.apk');

const meta = {
  version,
  versionCode,
  bytes: statSync(apkPath).size,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  builtAt: new Date().toISOString(),
  url: '/download/sora.apk',
  fileName: `sora-${version}.apk`,
};
writeFileSync('public/sora-apk.json', JSON.stringify(meta, null, 2) + '\n');

// The service worker's cache name carries the release, so a new build retires the old cache instead
// of serving a stale bundle after a deploy.
// The web bundle records the release it was built for, so its update check has something real to compare.
writeFileSync(
  'src/release.ts',
  `/**\n * The release this web bundle belongs to. scripts/publish-apk.mjs rewrites this file on every\n * publish, from the same Gradle version the APK is built from.\n */\nexport const RELEASE = { version: '${version}', versionCode: ${versionCode} };\n`
);

const pwaPath = 'worker/pwa.ts';
const pwa = readFileSync(pwaPath, 'utf8');
const swBuild = 'v' + version.replace(/\./g, '-');
const updated = pwa.replace(/const SW_BUILD = '[^']*';/, `const SW_BUILD = '${swBuild}';`);
if (updated !== pwa) {
  writeFileSync(pwaPath, updated);
  console.log(`Service worker cache is now ${swBuild}`);
}
console.log(`Published ${meta.fileName} (${meta.bytes} bytes) from versionCode ${versionCode}`);
