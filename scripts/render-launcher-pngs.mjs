#!/usr/bin/env node
/**
 * Renders the legacy launcher PNGs (one per density) from the per-density HTML that
 * scripts/set-launcher-icon.mjs leaves behind, and copies them in place of the markup files.
 *
 *   node scripts/render-launcher-pngs.mjs            # in the app's res directory
 *   node scripts/render-launcher-pngs.mjs --dry-run --out /tmp/icon-test
 */
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/tmp/verify/node_modules/puppeteer-core/lib/cjs/puppeteer/puppeteer-core.js';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const res = outIndex >= 0 ? args[outIndex + 1] : join(here, '..', 'android', 'app', 'src', 'main', 'res');

const dirs = readdirSync(res).filter((d) => d.startsWith('mipmap-') && !d.includes('anydpi'));
if (dirs.length === 0) {
  console.error(`No mipmap-<density> folders under ${res}. Run set-launcher-icon.mjs first.`);
  process.exit(1);
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();

for (const dir of dirs) {
  const html = join(res, dir, 'ic_launcher_render.html');
  if (!existsSync(html)) {
    console.warn(`  ${dir}: no render sheet, skipped`);
    continue;
  }
  const size = Number((html.match(/__SIZE__/) ? null : null) || dir) || 0;
  const px = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }[dir.replace('mipmap-', '')] || 192;
  await page.setViewport({ width: px, height: px, deviceScaleFactor: 1 });
  await page.goto('file://' + html, { waitUntil: 'load' });
  const png = join(res, dir, 'ic_launcher.png');
  await page.screenshot({ path: png });
  // Round launchers get the same artwork; the system masks it to a circle.
  renameSync(png, join(res, dir, 'ic_launcher_round.png'));
  await page.goto('file://' + html, { waitUntil: 'load' });
  await page.screenshot({ path: png });
  rmSync(html);
  console.log(`  ${dir}: ${px}px`);
}

await browser.close();
console.log(`Launcher PNGs written under ${res}`);
