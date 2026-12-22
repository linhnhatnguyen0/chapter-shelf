"""Book covers in the real extension or desktop app, against the local mock sites.
Run from the workspace folder: work/venv/Scripts/python chapter-shelf/desktop/tests/test-cover.py extension|desktop"""
import io, json, os, re, shutil, subprocess, sys, time, zipfile
from pathlib import Path
os.environ['PLAYWRIGHT_BROWSERS_PATH'] = str(Path('work/browsers').resolve())
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
HERE = Path(__file__).resolve().parent if '__file__' in globals() else Path('.'); sys.path.insert(0, str(HERE)); from check_azw3 import read
ROOT = HERE.parents[1]; PART = sys.argv[1]
d = Path('work/test-cover-' + PART).resolve(); shutil.rmtree(d, ignore_errors=True); d.mkdir()
exec((HERE / '_mocks_desktop.py').read_text('utf8'))
bad = []
def check(name, ok, info=''):
    bad.extend([] if ok else [name]); print('PASS' if ok else 'FAIL', PART, name, info, flush=True)
MINE = d / 'mine.png'; Image.new('RGB', (300, 450), '#00c000').save(MINE)
MINE2 = d / 'mine2.png'; Image.new('RGB', (300, 450), '#0000d0').save(MINE2)
def color(data):   # the middle of the lower part, away from any text
    im = Image.open(io.BytesIO(data)).convert('RGB'); return im.getpixel((im.width // 2, im.height * 9 // 10))
def near(data, want): return all(abs(a - int(want[1 + 2 * i:3 + 2 * i], 16)) < 14 for i, a in enumerate(color(data)))
def epub_cover(f):
    z = zipfile.ZipFile(f); opf = z.read('Book/package.opf').decode()
    href = [re.search(r'href="([^"]+)"', m)[1] for m in re.findall(r'<item [^>]*>', opf) if 'properties="cover-image"' in m]
    assert len(href) == 1; return z.read('Book/' + href[0]), len(re.findall('<itemref', opf))

def scenarios(p, home, saved, has_mhtml):
    p.on('pageerror', lambda e: check('no page error', False, str(e)))
    def open_page(link=''):
        p.goto('about:blank') if PART == 'extension' else None
        if PART == 'extension': p.goto(home)
        else: p.reload()
        p.wait_for_timeout(500)
        if link: p.check('#srcWeb'); p.fill('#link', link)
    def wait_done(): p.wait_for_timeout(500); p.wait_for_function("()=>document.getElementById('stop').disabled", timeout=120000); p.wait_for_timeout(300)
    def pick(ranges): p.click('#scan'); wait_done(); p.fill('article .bar input', ranges); p.click('article .bar button >> nth=0')
    def run(): p.click('#start'); wait_done(); return p.inner_text('#log')
    FOUND, NONE = 'Đã thêm ảnh bìa bộ truyện', 'Dùng trang 1 làm bìa'

    open_page('https://daomeoden.net/truyen-tranh/test-series'); pick('1-2'); log = run(); f = saved(); r = [read(x) for x in f]
    check('Daomeoden: both chapters share the series cover, not the logo', len(r) == 2 and all(near(x['cover'], COVER['dao']) for x in r) and log.count(FOUND) == 1, log[-300:] if len(r) != 2 else '')
    check('Daomeoden: page 1 unchanged', all(not near(x['jpegs'][0], COVER['dao']) and len(x['pages']) == 3 for x in r))

    p.select_option('#coverMode', 'page'); log = run(); f = saved(); r = [read(x) for x in f]
    check('page 1 chosen: saved again with page 1, site cover not searched', len(r) == 2 and all(x['cover'] == x['jpegs'][0] for x in r) and 'bìa' not in log, log[-300:])
    p.select_option('#coverMode', 'series'); run(); check('back to series cover: already saved', saved() == [])
    p.select_option('#coverMode', 'custom'); check('custom without an image: file field shown, start off', p.is_visible('#cover') and p.is_disabled('#start'))
    p.set_input_files('#cover', str(MINE)); log = run(); f = saved()
    check('custom image on a website book', len(f) == 2 and all(near(read(x)['cover'], '#00c000') for x in f) and FOUND not in log, log[-300:])

    open_page('https://hinettruyen.com/truyen-tranh/test-hi/chuong-2')
    p.evaluate("()=>{const f=window.fetch;window.fetch=(u,o)=>String(u).endsWith('cover.jpg')?Promise.reject(new TypeError('Failed to fetch')):f(u,o)}")
    pick('1.5'); log = run(); f = saved()
    check('Hinettruyen: cover read from the saved page when the image host refuses', len(f) == 1 and near(read(f[0])['cover'], COVER['hi']), log[-300:])

    open_page('https://reader.example/manga/list/chapter-1'); log = run(); f = saved()
    check('any reader, no chapter list: cover from the page metadata', len(f) == 1 and near(read(f[0])['cover'], COVER['list']), log[-300:])

    open_page('https://reader.example/manga/demo/chapter-1'); log = run(); f = saved(); r = read(f[0]) if f else None
    check('no series cover: page 1 is used', bool(r) and r['cover'] == r['jpegs'][0] and NONE in log, log[-300:])

    open_page(); check('series cover is the default, no file field', p.input_value('#coverMode') == 'series' and not p.is_visible('#cover')); p.check('#srcFiles'); p.set_input_files('#local', [str(local / '2.png')]); log = run(); f = saved(); r = read(f[0])
    check('local images: page 1, no cover search', r['cover'] == r['jpegs'][0] and 'bìa' not in log, log)
    p.select_option('#coverMode', 'custom'); p.set_input_files('#cover', str(MINE)); run(); f = saved(); r = read(f[0]) if f else None
    check('own cover: saved again with it', bool(r) and near(r['cover'], '#00c000') and len(r['pages']) == 1)
    run(); check('own cover: same settings are skipped', saved() == [])
    p.set_input_files('#cover', str(MINE2)); p.select_option('#format', 'epub'); run(); f = saved(); c, n = epub_cover(f[0])
    check('own cover in EPUB, not added as a page', near(c, '#0000d0') and n == 1)
    p.select_option('#coverMode', 'page'); run(); f = saved(); c, n = epub_cover(f[0])
    check('EPUB without a cover marks page 1', not near(c, '#0000d0') and n == 1)
    p.select_option('#format', 'pdf'); check('cover picker off for PDF', p.is_disabled('#coverMode'))
    check('everything translated', not [m for m in p.evaluate('[...window.__shelfMisses]') if 'over' in m], str(p.evaluate('[...window.__shelfMisses]')))
    p.select_option('#format', 'azw3'); p.select_option('#coverMode', 'custom'); p.wait_for_timeout(300); p.screenshot(path=str(d / 'page.png'), full_page=True)

with sync_playwright() as pw:
    if PART == 'extension':
        ext = d / 'ext'; shutil.copytree(os.environ.get('SHELF_EXT', ROOT / 'extension'), ext)
        m = json.loads((ext / 'manifest.json').read_text('utf8')); m['host_permissions'] = ['https://*/*']; m['permissions'] += m.pop('optional_permissions')
        (ext / 'manifest.json').write_text(json.dumps(m), 'utf8')
        ctx = pw.chromium.launch_persistent_context(str(d / 'profile'), channel='chromium', headless=True, viewport={'width': 1280, 'height': 900},
            args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', *CHROME_ARGS])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        p = ctx.new_page(); home = sw.url.replace('open.js', 'index.html'); p.goto(home); seen = set()
        def saved():
            new = [x for x in p.evaluate("chrome.downloads.search({}).then(l=>l.map(x=>[x.id,x.filename]))") if x[0] not in seen]
            seen.update(x[0] for x in new); return [x[1] for x in sorted(new)]
        scenarios(p, home, saved, True); ctx.close()
    else:
        dl = d / 'downloads'; env = dict(os.environ, CHAPTER_SHELF_PROFILE=str(d / 'profile'), CHAPTER_SHELF_DOWNLOADS=str(dl),
            CHAPTER_SHELF_TEST_HOST_RULES=f'MAP * 127.0.0.1:{PORT}, EXCLUDE localhost', CHAPTER_SHELF_TEST_INSECURE='1', CHAPTER_SHELF_TEST_EDGE_PORT='9377')
        proc = subprocess.Popen([str(ROOT / 'desktop/node_modules/electron/dist/electron.exe'), str(ROOT / 'desktop'), '--remote-debugging-port=9375'],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(60):
                try: b = pw.chromium.connect_over_cdp('http://127.0.0.1:9375'); break
                except Exception: time.sleep(.5)
            time.sleep(1); p = next(q for c in b.contexts for q in c.pages if q.url.startswith('shelf://app/index.html')); seen = set()
            def saved():
                new = sorted((x for x in dl.rglob('*') if x.is_file() and x not in seen), key=lambda x: x.stat().st_mtime) if dl.exists() else []
                seen.update(new); return new
            scenarios(p, p.url, saved, True)
        finally: proc.terminate()
print('FAILED: ' + ', '.join(bad) if bad else 'ALL PASSED'); sys.stdout.flush(); os._exit(bool(bad))
