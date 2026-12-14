# Sora agent - browser extension

This extension lets Sora carry out a task in your own browser, where you are already signed in to
your sites. Sora plans the steps on its server; the extension only performs them and reports what
the page shows.

## Install (Chrome or Edge, desktop)

1. Download `extension.zip` from the Sora agent page (`/agent` -> "تنزيل الإضافة") and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped `extension` folder.
4. Open the Sora agent page (`https://sora.sora-ai.workers.dev/agent`), press "اربط متصفح جديد",
   and copy the 6-character code.
5. Click the extension icon, paste the code, press "اربط".

The popup shows "متوصل" when the pairing worked. Keep Chrome open while a task runs.

Chrome on Android cannot install extensions. On a phone, use a Chromium browser that supports them
(Kiwi, Firefox) or use the GitHub runner instead.

## Site access

The extension asks for **no site access** when you install it. The first time a task needs a site,
it stops, and the toolbar icon shows `!`. Open the icon, read which site it needs, and press
"اسمح للموقع". That grants that one site only. Every site you have granted is listed in the popup,
each with a "شيل" button that takes it back.

Chrome only shows its permission prompt from a click, so a task can never grant itself a site.
If you want a task to run on another site, it will stop again and ask for that site.

## What it does and does not touch

- It opens its own tab for each task and only acts in that tab. It does not touch your other tabs.
- It reads the visible text and the links of the page it is working on, and sends only that.
- It never reads cookies, `localStorage`, saved passwords, or the contents of password fields.
  Typing into a password field is refused outright.
- It refuses to submit a purchase, a booking, or a message on its own: the agent loop is told never
  to pay, book, buy, send or delete.
- The pairing token is stored in the extension's own storage and can be removed with "افصل الجهاز".

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest. `key` pins the extension ID so the Sora page can wake it. |
| `background.js` | Polls the Worker, runs one action at a time, reports the observation. |
| `access.js` | Site permission gate: refuses any page the person has not granted, and remembers which site a task is waiting for. |
| `popup.html` / `popup.js` | Pair, unpair, see status. |

## Notes

- The service worker sleeps when idle; `chrome.alarms` wakes it every 30 seconds, and the Sora agent
  page wakes it immediately when you start a task.
- If you host Sora on a different domain, change `externally_connectable.matches` in
  `manifest.json` to your origin, and update `EXT_ID` in the popup if you re-key the extension.
