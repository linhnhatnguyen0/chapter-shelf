"""AZW3 output in the real extension (Chromium) and the real desktop app (Electron), local files only.
Run from the workspace folder: work/venv/Scripts/python chapter-shelf/desktop/tests/test-azw3.py [extension|desktop]
The two halves use separate folders, so they can run at the same time."""
import io, json, os, shutil, subprocess, sys, time
from pathlib import Path
os.environ['PLAYWRIGHT_BROWSERS_PATH'] = str(Path('work/browsers').resolve())
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).parent)); from check_azw3 import read
from PIL import Image, ImageDraw
ROOT = Path(__file__).resolve().parents[2]
ZIP = Path('outputs/Toan-Tri-Doc-Gia-Chapter-1-images.zip').resolve(); PDF = Path('work/epub30/Mixed.pdf').resolve()
PART = sys.argv[1] if len(sys.argv) > 1 else 'all'
d = Path('work/test-azw3-' + PART).resolve(); shutil.rmtree(d, ignore_errors=True); d.mkdir()
shutil.copyfile(PDF, d / 'Second.pdf'); bad = []
def check(name, ok, info=''):
    bad.extend([] if ok else [name]); print('PASS' if ok else 'FAIL', name, info, flush=True)

# Strips 1.5, 2 and 3.4 screens tall, with a black "text line" every 110 px, as images and as a PDF.
def strip(screens):
    im = Image.new('RGB', (800, round(800 * 1680 / 1264 * screens)), 'white'); g = ImageDraw.Draw(im); n = 0
    for y in range(40, im.height - 60, 110): g.rectangle([100, y, 600, y + 40], fill='black'); n += 1
    return im, n
tall = [strip(x) for x in (1.5, 2, 3.4)]; TALL_IMAGES = [d / f'{i}.png' for i in range(3)]; TALL_PDF = d / 'Tall.pdf'
for (im, _), f in zip(tall, TALL_IMAGES): im.save(f)
tall[2][0].save(TALL_PDF)
def text_lines(jpegs):
    """Per page, the heights of the black lines: a line cut in two would show up as extra, shorter ones."""
    out = []
    for j in jpegs:
        im = Image.open(io.BytesIO(j)).convert('L'); col = [im.getpixel((im.width * 2 // 5, y)) < 128 for y in range(im.height)]
        runs = []; n = 0
        for dark in col + [False]:
            if dark: n += 1
            elif n: runs.append(n); n = 0
        out.append(runs)
    return out
def uncut(jpegs, total):
    lines = text_lines(jpegs)
    return sum(map(len, lines)) == total and all(max(r) - min(r) <= 3 for r in lines if r), [len(r) for r in lines]

def flow(app, p, saved):
    p.on('pageerror', lambda e: check(app + ' page error', False, str(e)))
    check(app + ' defaults: AZW3, 1264x1680', p.input_value('#format') == 'azw3' and p.input_value('#size') == '1264x1680')
    def run(files, **opts):
        p.check('#srcFiles'); p.set_input_files('#local', [str(f) for f in files]); p.wait_for_timeout(2500)
        for k, v in opts.items(): p.select_option('#' + k, v)
        label = p.inner_text('#start'); p.click('#start'); p.wait_for_timeout(500)
        p.wait_for_function("()=>document.getElementById('stop').disabled", timeout=300000)
        return label, p.inner_text('#status'), saved()
    label, st, f = run([ZIP], format='azw3', bookMode='chapter')
    ok = f and f.suffix == '.azw3'; r = read(f) if ok else {}
    check(app + ' chapter ZIP -> AZW3', ok and r['pages'] and all((w, h) == (1264, 1680) or w > h and w <= 1680 and h <= 1264 for w, h in r['pages']), f'{label} | {st} | {f} {r and len(r["pages"])} {r and r["toc"]}')
    if ok: shutil.copyfile(f, d / f'{app}-chapter.azw3')
    label, st, f = run([PDF, d / 'Second.pdf'], format='azw3', bookMode='one', direction='rtl')
    ok = f and f.suffix == '.azw3'; r = read(f) if ok else {}
    check(app + ' two PDFs -> one AZW3, 2 contents entries', ok and [t for t, _ in r['toc']] == ['Mixed', 'Second'] and r['exth'][527] == 'rtl', f'{label} | {st} | {r and r["pages"]}')
    _, st, f = run(TALL_IMAGES, format='azw3', bookMode='chapter', direction='ltr', layout='original')
    r = read(f) if f else {'pages': [], 'jpegs': []}; ok, info = uncut(r['jpegs'], sum(n for _, n in tall))
    check(app + ' tall images: 1.5 screens -> 1 page, 2 -> 2, 3.4 -> 4, no line cut', ok and len(r['pages']) == 7, f'{st} {info}')
    _, st, f = run([TALL_PDF], format='azw3'); r = read(f) if f else {'pages': [], 'jpegs': []}; ok, info = uncut(r['jpegs'], tall[2][1])
    check(app + ' tall PDF page -> 4 full pages, no line cut', ok and r['pages'] == [(1264, 1680)] * 4, f'{st} {info} {r["pages"]}')
    p.select_option('#layout', 'panels')
    label, st, f = run([ZIP], format='epub', bookMode='chapter', direction='ltr')
    check(app + ' EPUB still works', f and f.suffix == '.epub', f'{label} | {st}')
    print('  untranslated:', p.evaluate('[...(window.__shelfMisses||[])]'))
    p.select_option('#format', 'azw3'); check(app + ' ready to run again', p.is_enabled('#start')); p.wait_for_timeout(400); p.screenshot(path=str(d / f'{app}.png'), full_page=True)

def watcher(folder):
    seen = set()
    def saved():
        new = [x for x in folder.rglob('*') if x.is_file() and x not in seen] if folder.exists() else []
        seen.update(new); return new[0] if len(new) == 1 else None
    return saved

with sync_playwright() as pw:
    if PART != 'desktop':
        ext = ROOT / 'extension'; ctx = pw.chromium.launch_persistent_context(str(d / 'profile'), channel='chromium', headless=True,
            args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'], viewport={'width': 1280, 'height': 900})
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        p = ctx.new_page(); p.goto(sw.url.replace('open.js', 'index.html'))
        seen = set()
        def saved():
            items = p.evaluate("chrome.downloads.search({}).then(l=>l.map(x=>[x.id,x.filename,x.state]))")
            new = [Path(x[1]) for x in items if x[0] not in seen]; seen.update(x[0] for x in items)
            if len(new) != 1: return None
            # Playwright stores downloads under a random name; recover the requested one.
            want = p.evaluate("window.__lastName"); out = d / 'ext' / Path(want).name; out.parent.mkdir(exist_ok=True)
            shutil.copyfile(new[0], out); return out
        p.evaluate("()=>{const f=chrome.downloads.download.bind(chrome.downloads);chrome.downloads.download=o=>{window.__lastName=o.filename;return f(o)}}")
        flow('extension', p, saved); ctx.close()

    if PART != 'extension':
        env = dict(os.environ, CHAPTER_SHELF_PROFILE=str(d / 'app-profile'), CHAPTER_SHELF_DOWNLOADS=str(d / 'app-downloads'))
        exe = os.environ.get('SHELF_TEST_EXE')
        cmd = [exe] if exe else [str(ROOT / 'desktop/node_modules/electron/dist/electron.exe'), str(ROOT / 'desktop')]
        proc = subprocess.Popen(cmd + ['--remote-debugging-port=9365'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(60):
                try: b = pw.chromium.connect_over_cdp('http://127.0.0.1:9365'); break
                except Exception: time.sleep(.5)
            time.sleep(1); p = next(q for c in b.contexts for q in c.pages if q.url.startswith('shelf://app/index.html'))
            flow('desktop', p, watcher(d / 'app-downloads'))
        finally: proc.terminate()
print('FAILED: ' + ', '.join(bad) if bad else 'ALL PASSED'); sys.exit(bool(bad))
