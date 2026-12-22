"""Chapter Shelf Desktop (Electron, 3.1.1 pages, Edge reader) end-to-end test.
The 3.0 scenarios plus the 3.1/3.1.1 chapter lists (Hinettruyen, any reader). Every host is mapped to a local HTTPS
server by CHAPTER_SHELF_TEST_HOST_RULES, and the test stops if that mapping is not active."""
import io, json, os, re, shutil, subprocess, sys, time, urllib.request, zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

APP = Path('outputs/ChapterShelfDesktop').resolve()
d = Path('work/test-desktop311').resolve()
shutil.rmtree(d, ignore_errors=True); d.mkdir()
out = d / 'out'; out.mkdir()
downloads = d / 'downloads'
exec(Path('work/_mocks_desktop.py').read_text('utf8'))   # picture(), local images, mock handlers, server, PORT, blocked, hits

results = []
def check(name, ok, info=''):
    results.append((name, ok)); print(('PASS ' if ok else 'FAIL ') + name, info, flush=True)

seen = set()
def new_files():
    files = sorted(p for p in downloads.rglob('*') if p.is_file()) if downloads.exists() else []
    fresh = [p for p in files if p not in seen]; seen.update(fresh)
    return fresh
rel = lambda files: [p.relative_to(downloads).as_posix() for p in files]
def toc(path):
    with zipfile.ZipFile(path) as z:
        return re.findall(r'<li><a href="(p\d+)\.xhtml">([^<]*)</a>', z.read('Book/nav.xhtml').decode().split('page-list')[0])
def sizes(path):
    with zipfile.ZipFile(path) as z:
        names = sorted(k for k in z.namelist() if re.search(r'\d\.jpg$', k))   # pages, not cover.jpg
        return names, [Image.open(io.BytesIO(z.read(k))).size for k in names]

PORT_CDP = 9345
PORT_EDGE = 9347
env = dict(os.environ, CHAPTER_SHELF_PROFILE=str(d / 'profile'), CHAPTER_SHELF_DOWNLOADS=str(downloads),
           CHAPTER_SHELF_TEST_HOST_RULES=f'MAP * 127.0.0.1:{PORT}, EXCLUDE localhost', CHAPTER_SHELF_TEST_INSECURE='1',
           CHAPTER_SHELF_TEST_EDGE_PORT=str(PORT_EDGE), CHAPTER_SHELF_LANG='en')   # English UI; test-desktop-vi.py covers Vietnamese
# SHELF_TEST_EXE runs a packaged build (dist\win-unpacked\Chapter Shelf.exe or the portable exe) instead.
LAUNCH = [os.environ['SHELF_TEST_EXE']] if os.environ.get('SHELF_TEST_EXE') else [str(APP / 'node_modules/electron/dist/electron.exe'), str(APP)]
proc = subprocess.Popen(LAUNCH + [f'--remote-debugging-port={PORT_CDP}'],
                        env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
CDP = f'http://127.0.0.1:{PORT_CDP}'
try:
    with sync_playwright() as pw:
        for _ in range(60):
            try: b = pw.chromium.connect_over_cdp(CDP); break
            except Exception: time.sleep(0.5)
        else: raise SystemExit('Electron did not start')
        p = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('shelf://app/index.html'))
        def edge_urls():   # pages open in the app's Edge window (read from its test port, nothing attached)
            try: return [t['url'] for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT_EDGE}/json/list', timeout=3)) if t['type'] == 'page']
            except Exception: return []
        all_urls = edge_urls
        p.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
        p.on('console', lambda m: print('CONSOLE', m.text[:200], flush=True) if m.type == 'error' else None)

        # 0. Guard: the mock server must receive the app's requests before anything else runs.
        probe = p.evaluate("fetch('https://reader.example/img/1/1.jpg').then(r=>r.status).catch(e=>String(e))")
        if probe != 200 or blocked: raise SystemExit(f'Host mapping not active ({probe}). Stopped before any test.')
        check('requests go to the mock server', True)

        # Edge reader: the Browser item starts the app's own Edge, which must use the same mapping.
        check('Browser and Use Edge Page items added to the header', p.is_visible('#browserToggle') and p.is_visible('#useEdge'))
        p.click('#browserToggle')
        for _ in range(60):
            if edge_urls(): break
            time.sleep(0.5)
        eb = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT_EDGE}')
        ep = eb.contexts[0].pages[0] if eb.contexts[0].pages else eb.contexts[0].new_page()
        ep.goto('https://guard.invalid/check')
        if 'https://guard.invalid/check' not in blocked or ep.inner_text('body').strip() != 'blocked':
            raise SystemExit('Edge host mapping not active. Stopped before any test.')
        blocked.remove('https://guard.invalid/check')
        check('Edge opens with its own profile and the mock mapping', p.get_attribute('#browserToggle', 'aria-pressed') == 'true'
              and (d / 'profile' / 'Edge reader').is_dir(), p.get_attribute('#browserToggle', 'aria-pressed'))

        def start(timeout=240):
            p.click('#start'); p.wait_for_timeout(500)
            try: p.wait_for_function("()=>document.getElementById('stop').disabled", timeout=timeout * 1000)
            except Exception:
                print('TIMEOUT', p.inner_text('#status'), p.inner_text('#log')[-600:], flush=True); p.click('#stop'); p.wait_for_timeout(1500)
            return p.inner_text('#status')
        def setup(**kw):
            for k, v in kw.items():
                if isinstance(v, bool): p.set_checked('#' + k, v)
                else: p.select_option('#' + k, v)

        # Desktop wording on the 3.1.1 page.
        check('desktop wording for the reader', p.inner_text('#reader') == 'Show Reader' and 'Edge window' in p.inner_text('#where'), p.inner_text('#where'))

        # A. Files on this computer: local images in three formats, landscape handling.
        p.check('#srcFiles')
        p.set_input_files('#local', [str(local / n) for n in ('10.png', '3.webp', '1.jpg', '2.png')])
        setup(size='1272x1696', wide='keep', skip=False, bookMode='chapter')
        for fmt in ('kindle', 'epub', 'pdf'):
            setup(format=fmt); st = start(); got = new_files()
            check(f'local images -> {fmt}', st.startswith('Done · 1 saved') and len(got) == 1, f'{st} {rel(got)}')
            if fmt == 'kindle' and got:
                shutil.copyfile(got[0], out / 'local-kindle.zip')
                names_, sz = sizes(got[0])
                check('Kindle ZIP: 001.. names, wide image kept on a landscape page', names_[0] == '001.jpg' and sz == [(1272, 1696), (1272, 1696), (1272, 1696), (1696, 954), (1272, 1696)], f'{names_} {sz}')
            if fmt == 'epub' and got: shutil.copyfile(got[0], out / 'local.epub')
        check('files saved under Downloads/Chapter Shelf/Rebuilt', all(n.startswith('Chapter Shelf/Rebuilt/') for n in rel(sorted(seen))), rel(sorted(seen)))
        setup(format='kindle', wide='fit'); start(); got = new_files()
        check('Fit on a portrait page pads the wide image', bool(got) and set(sizes(got[0])[1]) == {(1272, 1696)}, str(got and sizes(got[0])[1]))
        setup(format='kindle', wide='split', direction='rtl'); start(); got = new_files()
        check('Split, right to left: wide image becomes two pages', bool(got) and len(sizes(got[0])[1]) == 6, str(got and sizes(got[0])[1]))

        # B. NetTruyenUS chapter as PDF + ZIP, with one image retried (fetch from the app, CORS opened by main.js).
        p.goto('shelf://app/index.html#' + 'https%3A%2F%2Fnettruyenus.monster%2Ftruyen%2Ftest-series-123-chap-1')
        p.wait_for_timeout(300)
        check('link from the address fills the URL and chapter', p.input_value('#link').endswith('-chap-1') and p.input_value('#first') == '1' and not p.url.endswith('chap-1'), p.url)
        setup(format='both', skip=False)
        st = start(); log = p.inner_text('#log'); got = new_files()
        check('NetTruyenUS PDF+ZIP with retry', st.startswith('Done · 1 saved') and 'Image retry 1' in log and len(got) == 2, f'{st} | {log!r} | {rel(got)}')

        # C. Any reader: chapters 1-2 (page capture through Chromium MHTML), one EPUB each, resume, then one book.
        p.goto('shelf://app/index.html#https%3A%2F%2Freader.example%2Fmanga%2Fdemo%2Fchapter-1'); p.wait_for_timeout(300)
        p.fill('#last', '2'); setup(format='epub', bookMode='chapter', wide='keep', direction='ltr', skip=True)
        st = start(); got = new_files(); names = rel(got)
        check('any reader: 2 chapters -> 2 EPUBs', st.startswith('Done · 2 saved') and len(got) == 2 and all(n.endswith('.epub') for n in names), f'{st} {names} {p.inner_text("#log")[-400:]!r}')
        if got: check('per-chapter EPUB has one contents entry', len(toc(got[0])) == 1, str(toc(got[0])))
        for i, f in enumerate(got): shutil.copyfile(f, out / f'auto{i}.epub')
        st = start(); check('resume skips saved EPUBs', st.startswith('Done · 0 saved, 2 skipped'), st)
        check('reader tab in Edge closed after the run', not any(u.startswith('https://reader.example') for u in all_urls()))
        setup(bookMode='one')
        check('one-book title suggestion', p.get_attribute('#title', 'placeholder') == 'demo Chapters 1-2', p.get_attribute('#title', 'placeholder'))
        st = start(); got = new_files(); names = rel(got)
        entries = toc(got[0]) if got else []
        check('any reader: one EPUB with both chapters', st.startswith('Done · One EPUB, 2 chapters') and names == ['Chapter Shelf/Books/demo Chapters 1-2.epub'] and [t for _, t in entries] == ['Chapter 0001', 'Chapter 0002'], f'{st} {names} {entries}')
        if got: shutil.copyfile(got[0], out / 'reader-book.epub')

        # D. Daomeoden from a chapter link: whole series list, ranges, per chapter and one book.
        p.goto('shelf://app/index.html#' + 'https%3A%2F%2Fdaomeoden.net%2Fdoc-truyen-tranh%2Ftest-series%2Fchuong-1-100-0'); p.wait_for_timeout(300)
        check('Daomeoden link shows the chapter list step only', p.is_visible('#pickerBox') and not p.is_visible('#rangeBox') and not p.is_visible('#manual') and p.is_disabled('#start'))
        p.click('#scan'); p.wait_for_timeout(500); p.wait_for_function("()=>!document.getElementById('settings').disabled", timeout=90000)
        labels = p.locator('.grid label').all_inner_texts()
        check('series list found from a chapter link, linked chapter ticked', len(labels) == 5 and p.locator('.grid input:checked').count() == 1 and '1 of 5' in p.inner_text('#pickerHint'), f'{p.inner_text("#status")} {labels} {p.inner_text("#pickerHint")}')
        p.fill('article .bar input', '2-3'); p.click('article button:has-text("Apply")')
        check('range 2-3 selects 2, 2.5 and both 3s', '4 of 5' in p.inner_text('#pickerHint'), p.inner_text('#pickerHint'))
        setup(bookMode='chapter', skip=True, wide='keep', format='kindle')
        st = start(); log = p.inner_text('#log'); got = new_files(); names = rel(got)
        check('Daomeoden: 4 Kindle ZIPs', st.startswith('Done · 4 saved') and len(got) == 4, f'{st} {names} {log!r}')
        if len(got) > 1: shutil.copyfile(got[1], out / 'dao-kindle.zip')
        check('duplicate chapter 3 files are distinct', any('103-0' in n for n in names) and any('104-0' in n for n in names) and any('0002.5' in n for n in names), str(names))
        check('image retry recovered (503 then OK)', hits.get('https://s1.imggo.net/books/102-0/2.jpg', 0) >= 2)
        st = start(); check('Daomeoden skips saved chapters', st.startswith('Done · 0 saved, 4 skipped'), st)
        before = sum(v for k, v in hits.items() if '.imggo.net/books/' in k)
        setup(format='epub', bookMode='one')
        st = start(); got = new_files(); names = rel(got)
        entries = [t for _, t in toc(got[0])] if got else []
        check('Daomeoden: one EPUB of 4 chapters, contents per chapter', st.startswith('Done · One EPUB, 4 chapters') and len(got) == 1 and entries == ['Chapter 2', 'Chapter 2.5', 'Chapter 3', 'Chapter 3'], f'{st} {names} {entries}')
        check('chapters loaded earlier are reused, not downloaded again', sum(v for k, v in hits.items() if '.imggo.net/books/' in k) == before)
        check('Daomeoden background tabs in Edge closed', not any('daomeoden.net' in u for u in all_urls()))
        if got: shutil.copyfile(got[0], out / 'dao-book.epub')

        # G. Hinettruyen (3.1.1): Load Chapter List expands the series list and waits for the added rows,
        # including chapter 0 and 1.5. Pages come through Edge's page capture.
        def scan(timeout=120):
            p.click('#scan'); p.wait_for_timeout(500)
            p.wait_for_function("()=>!document.getElementById('settings').disabled", timeout=timeout * 1000)
            return p.locator('.grid label').all_inner_texts()
        p.goto('shelf://app/index.html#' + 'https%3A%2F%2Fhinettruyen.com%2Ftruyen-tranh%2Ftest-hi%2Fchuong-2'); p.wait_for_timeout(300)
        check('Hinettruyen link offers Load Chapter List and First/Last', p.is_visible('#pickerBox') and p.is_visible('#rangeBox') and not p.is_visible('#manual'))
        labels = scan()
        check('Hinettruyen list expanded: 0, 1, 1.5, 2, 3 with chapter 2 ticked',
              [x.strip() for x in labels] == ['0', '1', '1.5', '2', '3'] and '1 of 5' in p.inner_text('#pickerHint'),
              f'{labels} {p.inner_text("#status")} {p.inner_text("#pickerHint")}')
        check('synopsis "Xem thêm" and links outside the list were not followed',
              not hits.get('hi /synopsis-page') and not hits.get('hi /truyen-tranh/test-hi/chuong-99'), str({k: v for k, v in hits.items() if k.startswith('hi ')}))
        check('a loaded list hides First/Last and offers Use First and Last', not p.is_visible('#rangeBox') and p.is_visible('#manual'))
        check('series tab in Edge closed after the scan', not any('/test-hi' in u for u in all_urls()), str(all_urls()))
        p.fill('article .bar input', '0-1, 1.5'); p.click('article button:has-text("Apply")')
        check('range "0-1, 1.5" selects 0, 1 and 1.5', '3 of 5' in p.inner_text('#pickerHint'), p.inner_text('#pickerHint'))
        setup(format='epub', bookMode='chapter', wide='keep', direction='ltr', skip=True)
        st = start(); got = new_files(); names = rel(got)
        check('Hinettruyen: 3 EPUBs named 0000, 0001, 0001.5',
              st.startswith('Done · 3 saved') and sorted(n.rsplit('/', 1)[-1] for n in names) == ['Chapter 0000.epub', 'Chapter 0001.5.epub', 'Chapter 0001.epub'],
              f'{st} {names} {p.inner_text("#log")[-400:]!r}')
        if got: check('Hinettruyen EPUB has 3 pages', len(sizes(got[0])[0]) == 3, str(sizes(got[0])[0]))
        for f in got: shutil.copyfile(f, out / ('hi-' + f.name.replace(' ', '-')))
        st = start(); check('Hinettruyen picked chapters skip when saved', st.startswith('Done · 0 saved, 3 skipped'), st)
        check('Hinettruyen reader tabs in Edge closed', not any('hinettruyen.com' in u for u in all_urls()), str(all_urls()))
        setup(bookMode='one')
        check('one-book title from the list', p.get_attribute('#title', 'placeholder') == 'Test Hi Chapters 0-1.5', p.get_attribute('#title', 'placeholder'))
        st = start(); got = new_files(); names = rel(got)
        entries = [t for _, t in toc(got[0])] if got else []
        check('Hinettruyen: one book, contents 0, 1, 1.5', st.startswith('Done · One EPUB, 3 chapters') and len(got) == 1 and entries == ['Chapter 0', 'Chapter 1', 'Chapter 1.5'], f'{st} {names} {entries}')
        if got: shutil.copyfile(got[0], out / 'hi-book.epub')

        # H. Any reader (3.1): Load Chapter List finds the series page from a chapter link, then Use First and Last.
        p.goto('shelf://app/index.html#' + 'https%3A%2F%2Freader.example%2Fmanga%2Flist%2Fchapter-2'); p.wait_for_timeout(300)
        labels = scan()
        check('any reader list found through the series page, chapter 2 ticked',
              [x.strip() for x in labels] == ['1', '2', '3'] and '1 of 3' in p.inner_text('#pickerHint'), f'{labels} {p.inner_text("#status")}')
        p.fill('article .bar input', '1, 3'); p.click('article button:has-text("Apply")')
        setup(format='epub', bookMode='chapter', skip=False)
        st = start(); got = new_files(); names = rel(got)
        check('any reader: picked chapters 1 and 3 -> 2 EPUBs', st.startswith('Done · 2 saved') and len(got) == 2
              and sorted(n.rsplit('/', 1)[-1] for n in names) == ['Chapter 0001.epub', 'Chapter 0003.epub'], f'{st} {names}')
        for f in got: shutil.copyfile(f, out / ('list-' + f.name.replace(' ', '-')))
        p.click('#manual'); p.wait_for_timeout(300)
        check('Use First and Last clears the list and returns to First/Last', p.locator('#books *').count() == 0 and p.is_visible('#rangeBox')
              and p.input_value('#first') == '2' and not p.is_visible('#manual') and not p.is_disabled('#start'), p.inner_text('#status'))

        # E. Two PDFs into one book (PDF.js module and worker served from shelf://).
        pdf2 = d / 'Second.pdf'; shutil.copyfile('work/epub30/Mixed.pdf', pdf2)
        p.goto('shelf://app/index.html'); p.reload(); p.check('#srcFiles')
        p.set_input_files('#local', [str(Path('work/epub30/Mixed.pdf').resolve()), str(pdf2)]); p.wait_for_timeout(2000)
        check('PDF preview appears', p.is_visible('#previewBox') and 'Landscape' in p.inner_text('#caption'), p.inner_text('#caption'))
        setup(format='epub', bookMode='one', wide='keep', skip=False); p.fill('#title', 'Two PDFs')
        st = start(); got = new_files(); names = rel(got)
        entries = [t for _, t in toc(got[0])] if got else []
        check('two PDFs -> one EPUB, 8 pages, 2 contents entries', st.startswith('Done · One EPUB, 2 chapters, 8 pages') and names == ['Chapter Shelf/Books/Two PDFs.epub'] and entries == ['Mixed', 'Second'], f'{st} {names} {entries}')
        if got: shutil.copyfile(got[0], out / 'pdf-book.epub')
        setup(format='pdf'); check('PDF source cannot be saved as PDF', p.is_disabled('#start') and 'Kindle EPUB' in p.inner_text('#fileHint'))

        # F. Browsing in Edge: Use Edge Page, settings kept, pop-ups blocked, nothing runs in Electron.
        p.goto('shelf://app/index.html'); p.reload(); p.wait_for_timeout(300)
        ep.goto('https://daomeoden.net/truyen-tranh/test-series'); ep.bring_to_front()
        p.click('#useEdge'); p.wait_for_timeout(600)
        check('Use Edge Page on Daomeoden fills the link and shows Load Chapter List', p.input_value('#link') == 'https://daomeoden.net/truyen-tranh/test-series' and p.is_visible('#scan'), p.input_value('#link') + ' ' + p.inner_text('#status'))
        setup(format='kindle', size='1072x1448')
        ep.goto('https://reader.example/manga/demo/chapter-2')
        p.click('#useEdge'); p.wait_for_timeout(600)
        check('Use Edge Page again replaces the link and keeps the settings',
              p.input_value('#link') == 'https://reader.example/manga/demo/chapter-2' and p.input_value('#first') == '2'
              and p.input_value('#format') == 'kindle' and p.input_value('#size') == '1072x1448' and p.is_visible('#rangeBox'),
              f"{p.input_value('#link')} {p.input_value('#first')} {p.input_value('#format')}")
        # A reader tab opened by the app: pop-ups it opens (even on a click) are closed at once.
        tid = p.evaluate("chrome.tabs.create({url:'https://reader.example/manga/demo/chapter-1',active:false}).then(t=>t.id)")
        p.wait_for_timeout(1500)
        rt = next(pg for pg in eb.contexts[0].pages if pg.url.endswith('/chapter-1'))
        rt.evaluate("window.open('https://reader.example/manga/demo/chapter-3')")   # Playwright evaluates with a user gesture
        p.wait_for_timeout(1500)
        check('pop-ups from reader tabs are closed', not any('chapter-3' in u for u in all_urls()), str(all_urls()))
        p.evaluate(f"chrome.tabs.remove({tid})"); p.wait_for_timeout(500)
        check('reader tab closed through chrome.tabs.remove', not any(u.endswith('/chapter-1') for u in all_urls()), str(all_urls()))
        electron_pages = [x.url for x in pw.chromium.connect_over_cdp(CDP).contexts[0].pages]
        check('no web page ever opened inside Electron', all(u.startswith('shelf://') for u in electron_pages), str(electron_pages))
        eb.close()
        b.close()
finally:
    proc.terminate()
    time.sleep(2)
    # terminate() skips the app's own shutdown, so close the test's Edge here (only the one using the test profile).
    subprocess.run(['powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | "
                    "Where-Object { $_.CommandLine -like '*test-desktop311*Edge reader*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"])
    try: proc.wait(10)
    except Exception: proc.kill()

# Edge's own service traffic (updates, sync, news) also lands on the mock and is refused there.
edge_own = re.compile(r'^https://[^/]*(microsoft|msn|bing|live|msedge|office|windows|skype|azureedge|msftconnecttest|gstatic|googleapis|google)\.')
app_blocked = [u for u in blocked if not edge_own.match(u) and not u.startswith('https://guard.invalid/')]
print('Edge service requests refused by the mock:', len(blocked) - len(app_blocked))
check('no request left the mock server', not app_blocked, str(app_blocked[:5]))
failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed', 'FAILED: ' + ', '.join(failed) if failed else '')
sys.exit(1 if failed else 0)
