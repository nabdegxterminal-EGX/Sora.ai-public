#!/usr/bin/env node
/**
 * Installs a launcher icon candidate into the Android app.
 *
 *   node scripts/set-launcher-icon.mjs candidate-4-slash-pair
 *   node scripts/set-launcher-icon.mjs candidate-4-slash-pair --dry-run --out /tmp/icon-test
 *
 * The candidates live in /downloads as:
 *   icon-<name>.png                     the review sheet (not installed)
 *   icon-<name>-adaptive-foreground.png 432x432 mark on transparency, inside the safe zone
 *   icon-<name>-adaptive-background.png 432x432 solid tile
 *
 * Writes the adaptive icon for API 26+ and rasterised legacy icons for older phones, then points
 * the manifest at them. Nothing else changes, so the build after a pick is a normal release build.
 */
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appRes = join(here, '..', 'android', 'app', 'src', 'main', 'res');
const manifestPath = join(here, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const outIndex = args.indexOf('--out');
const outRoot = outIndex >= 0 ? args[outIndex + 1] : null;
if (!name) {
  console.error('Usage: node scripts/set-launcher-icon.mjs <candidate-name> [--dry-run --out DIR]');
  process.exit(1);
}

const sourceDir = process.env.ICON_SOURCE || '/downloads';
const fg = join(sourceDir, `icon-${name}-adaptive-foreground.png`);
const bg = join(sourceDir, `icon-${name}-adaptive-background.png`);
for (const f of [fg, bg]) {
  if (!existsSync(f)) {
    console.error(`Missing layer: ${f}`);
    process.exit(1);
  }
}

const res = dryRun && outRoot ? outRoot : appRes;
const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

const adaptiveDir = join(res, 'mipmap-anydpi-v26');
mkdirSync(adaptiveDir, { recursive: true });
mkdirSync(join(res, 'drawable'), { recursive: true });

copyFileSync(fg, join(res, 'drawable', 'ic_launcher_foreground.png'));
copyFileSync(bg, join(res, 'drawable', 'ic_launcher_background.png'));

const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
writeFileSync(join(adaptiveDir, 'ic_launcher.xml'), adaptiveXml);
writeFileSync(join(adaptiveDir, 'ic_launcher_round.xml'), adaptiveXml);

// Legacy phones need one flat PNG per density. The preview sheet is 1278x899, so the layers are
// composed again at each size instead of being cropped out of it.
const html = `<!doctype html><html><body style="margin:0"><div id="t" style="position:relative;width:__SIZE__px;height:__SIZE__px;overflow:hidden;border-radius:__RADIUS__px">
<img src="file://${bg}" style="position:absolute;inset:0;width:100%;height:100%">
<img src="file://${fg}" style="position:absolute;inset:0;width:100%;height:100%">
</div></body></html>`;

console.log(`Installing ${name}`);
for (const [density, size] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${density}`);
  mkdirSync(dir, { recursive: true });
  const radius = Math.round(size * 0.227);
  writeFileSync(join(dir, 'ic_launcher_render.html'), html.replaceAll('__SIZE__', String(size)).replaceAll('__RADIUS__', String(radius)));
  console.log(`  mipmap-${density}: ${size}px`);
}

if (!dryRun) {
  const manifest = readFileSync(manifestPath, 'utf8');
  const updated = manifest
    .replace('android:icon="@drawable/sora_icon"', 'android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round"');
  if (updated === manifest) console.warn('Manifest already points at the launcher icon, or the expected line moved.');
  else writeFileSync(manifestPath, updated);
}

console.log(dryRun ? `Dry run: layers and markup written under ${res}` : 'Done. Rebuild the release APK.');
console.log('Rasterised PNGs still need a render pass: run scripts/render-launcher-pngs.mjs.');
