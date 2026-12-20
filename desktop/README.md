# Chapter Shelf Desktop (proof of concept)

Chapter Shelf 3.2.0 as a Windows app, built with Electron. Reader pages open in
Microsoft Edge, which the app starts with its own profile. It runs the same one-page pipeline as the 3.2.0 extension: a chapter or
series link (or PDFs, a Chapter Shelf ZIP, or images) becomes Kindle pages and
then an EPUB, a Kindle image ZIP or a PDF, per chapter or as one book.
It has no ML features yet.

The interface is in Vietnamese by default. The **English** / **Tiếng Việt** item in
the top navigation switches language (remembered between runs).

## Run it

You need Node.js 20 or newer and Microsoft Edge (included with Windows 11).

```powershell
npm install
```

```powershell
npm start
```

Files are saved to `Downloads\Chapter Shelf\...`, in the same folders the
extension uses.

## Build the Windows app

```powershell
npm run dist
```

This writes two files to `dist\`:
- `Chapter-Shelf-Setup-<version>.exe`: installer for the current user (no admin
  rights), with a Start menu and desktop shortcut and an uninstaller.
- `Chapter-Shelf-Portable-<version>.exe`: one file that runs without installing.
  It unpacks itself on every launch, so it starts a few seconds slower.

`dist\win-unpacked\Chapter Shelf.exe` is the same app as a plain folder. The build
is not code-signed, so Windows SmartScreen shows "Windows protected your PC" the
first time: choose More info, then Run anyway. Both versions keep settings and the
Edge profile in `%APPDATA%\Chapter Shelf`.

## Using the Edge reader

Cloudflare's verification does not complete in Electron's built-in browser, so
reader pages open in an ordinary Microsoft Edge window instead.

- Click **Browser** in the top navigation to open the Chapter Shelf Edge window.
  Browse to a chapter or series page there.
- Click **Use Edge Page** to put the link of the page shown in Edge into Chapter
  Shelf. This replaces clicking the extension icon in Chrome. Your other settings
  stay as they are. Then click Load Chapter List to tick chapters or enter a
  range such as 0-5, 12.5, or use First and Last.
- Load Chapter List reads the series in a background tab of the Edge window.
  On Hinettruyen it expands the full list; if verification appears, click
  Browser and complete it in that tab.
- During a run, the chapter being read opens as a tab in that window (**Show
  Reader** brings it forward). If the site asks for verification, complete it there.
- The Edge window uses its own profile in the app's data folder
  (`%APPDATA%\Chapter Shelf\Edge reader`). Your personal Edge profile,
  sign-ins and extensions are not used. Cookies, including a passed verification,
  are kept between runs.
- Edge closes when you close Chapter Shelf.

## How it works

The extension pages in `ui/` run unchanged. `src/renderer/chrome-shim.js` gives
them the parts of the Chrome extension API they use, backed by `src/main.js`:

| Extension API | Desktop app |
|---|---|
| `chrome.tabs` | Tabs in the app's Edge window (`src/edge.js`) |
| `chrome.scripting.executeScript` | An isolated world in the Edge tab, the same isolation as an extension content script |
| `chrome.pageCapture.saveAsMHTML` | Edge's own MHTML writer (`Page.captureSnapshot`) |
| `chrome.downloads` | Files written straight into the Downloads folder, with "name (1).ext" for duplicates |
| `chrome.storage.local` | `storage.json` in the app profile |
| Host permissions | Image responses are made readable by the app pages. Cookies are never sent with those requests. |

The app controls Edge through the DevTools protocol over a private pipe, so no
network port is opened. (Edge restarts itself once at launch, which would drop the
pipe; the app passes `--edge-skip-compat-layer-relaunch`, the switch Edge gives
itself on that restart. If a future Edge build still drops the pipe, the app falls
back to a port on 127.0.0.1 that Edge picks.) Edge is not disguised in any way.

Security notes:
- Web pages never run inside Electron. The app window shows only the
  Chapter Shelf pages, and they can only call the methods listed in `main.js`.
- Downloads started by websites in the Edge window are refused.
- Pop-ups opened by the app's reader tabs are closed. Tabs you browse in yourself
  keep Edge's normal pop-up blocker.

## Updating the pages from the extension

```powershell
npm run sync-ui
```

This copies `..\extension` into `ui\` (also run automatically before `npm start`
and `npm run dist`; `ui\` is not committed), leaving out
`manifest.json` and `open.js`. Pass a different extension folder as an argument
if needed. One sentence in `chapters.js` that says "Open the series in Chrome" is
reworded for the Edge window during the copy (the script stops if it no longer
finds it). The app adds the Browser and Use Edge Page items and changes two more
pieces of wording ("Show Reader", and the verification hint) when the page loads.

## Vietnamese interface

The translation comes from the extension: `extension/i18n-vi.js` (copied into `ui/`
with the other pages) translates what the pages show (text, buttons, hints, status
and log lines, and placeholder, title, aria-label and alt attributes) and adds the
language switch. The app sets `window.SHELF_DESKTOP` before it runs, so the few
sentences that differ use the Edge wording. Fixed text is looked up in a table; messages
built at run time, such as "Done · 3 saved, 0 skipped", are matched by patterns,
and messages joined with " · " are translated part by part. File names and the
contents of the books are not translated. Text with no translation stays in English
and is listed in `window.__shelfMisses`, which `tests/test-desktop-vi.py` and
`tests/test-ext-vi.py` check.
After syncing a new extension version, run that test to find new messages.
`CHAPTER_SHELF_LANG=en` or `vi` forces a language (the English test uses it).

Shortcut: Ctrl+Shift+I opens developer tools for the app page.

## Not done yet

- No code signing, and no automatic updates: install a new build over the old one.
- A few log and status messages still say "reader tab".
- No setting to choose the save folder. It always saves to Downloads.
- Needs Microsoft Edge. Chrome could be used the same way, but is not wired up.
- Use Edge Page takes the tab that is visible in the Edge window; with several
  Edge windows open, it takes the one whose page changed last.
- Tested end to end with local mock sites. On hinettruyen.com, an app-opened
  Edge tab shows Cloudflare's normal check; completing it was not tested
  automatically, because that step is yours.
