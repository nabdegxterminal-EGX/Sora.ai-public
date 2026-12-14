# Sora brand mark

The approved mark is the folded-S hexagon: a hexagon cut into four solid slabs
by three thin folds, so the light reads as a letter S turning in space. One
colour, no stars, no sparkles. He approved it on 2026-12-10 ("خلاص ثبت ده") and
it replaces the old sparkle-S everywhere.

## The two polarities

Same geometry, only the colour inverts. Never redraw or re-trace one to make the
other.

| Surface | File |
| --- | --- |
| Dark surfaces (site, app dark theme, launcher icon, splash) | `sora-mark-white.svg` / `sora-mark-white-1024.png` |
| Light surfaces (app light theme, print, light backgrounds) | `sora-mark-black.svg` / `sora-mark-black-1024.png` |
| Ready-made tiles, mark on a filled square | `sora-mark-white-on-black.svg` / `sora-mark-black-on-white.svg` (+ 1024 PNGs) |

Both SVGs share one `path` element with four subpaths. `fill` is the only
difference, so the shapes cannot drift apart. Every PNG in this folder was
rendered from the SVG at the stated size, not traced separately.

## Where each one is used

- Launcher and round icon: `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher{,_round}.xml`
  with `drawable-*/ic_launcher_foreground.png` (white mark, black background),
  generated at 108dp with the mark inside the 66dp safe circle.
- Login logo: `android/app/src/main/res/drawable/sora_logo.xml` (black, light theme)
  and `res/drawable-night/sora_logo.xml` (white, dark theme). True VectorDrawable,
  so it stays sharp at any size.
- Site header and sign-in page: `/logo.png`, served from `worker/logo.ts`
  (256px, white on transparent, dark UI).
- Favicon, PWA icons, apple-touch-icon: `/favicon.png`, `/icon-192.png`,
  `/icon-512.png`, `/icon-maskable-512.png`, served from `worker/pwa.ts`
  (white mark on a black tile so it reads on light and dark browser chrome;
  the maskable one keeps the mark inside the 80% safe circle).
- Share card: `/og.png`, 1200x630, served from `worker/pwa.ts`, used by
  `worker/seo.ts` for `og:image` and `twitter:image`.

## Geometry

The path was vectorised from the source artwork once (boundary trace, then
simplified to 8/6/6/9 vertices, 99.2% pixel overlap with the original). The
viewBox is 1000x1000, the mark fills the height and is centred, so it sits the
same way in a square frame at any size. Below 32px the thin folds start to
close up; keep small sizes at 48px or above.

## Regenerating

`sora-mark-*.svg` are the source of truth. Any new size should be rendered from
the SVG (`rsvg-convert -w N`, `resvg`, or a headless browser screenshot), never
scaled from a PNG and never re-traced from a screenshot.
