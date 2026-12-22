"""Chapter Shelf Desktop: Vietnamese interface test (default language, no override).
Runs real flows on the mock sites and checks that what the page shows is Vietnamese.
Any English text the translator could not handle is collected in window.__shelfMisses."""
import io, json, os, re, shutil, subprocess, sys, time, urllib.request, zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

APP = Path('outputs/ChapterShelfDesktop').resolve()
d = Path('work/test-desktop-vi').resolve()
shutil.rmtree(d, ignore_errors=True); d.mkdir()
shots = d / 'shots'; shots.mkdir()
downloads = d / 'downloads'
exec(Path('work/_mocks_desktop.py').read_text('utf8'))

results = []
def check(name, ok, info=''):
    results.append((name, ok)); print(('PASS ' if ok else 'FAIL ') + name, info, flush=True)

PORT_CDP, PORT_EDGE = 9355, 9357
env = dict(os.environ, CHAPTER_SHELF_PROFILE=str(d / 'profile'), CHAPTER_SHELF_DOWNLOADS=str(downloads),
           CHAPTER_SHELF_TEST_HOST_RULES=f'MAP * 127.0.0.1:{PORT}, EXCLUDE localhost', CHAPTER_SHELF_TEST_INSECURE='1',
           CHAPTER_SHELF_TEST_EDGE_PORT=str(PORT_EDGE))
env.pop('CHAPTER_SHELF_LANG', None)
# SHELF_TEST_EXE runs a packaged build (dist\win-unpacked\Chapter Shelf.exe or the portable exe) instead.
LAUNCH = [os.environ['SHELF_TEST_EXE']] if os.environ.get('SHELF_TEST_EXE') else [str(APP / 'node_modules/electron/dist/electron.exe'), str(APP)]
proc = subprocess.Popen(LAUNCH + [f'--remote-debugging-port={PORT_CDP}'],
                        env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    with sync_playwright() as pw:
        for _ in range(60):
            try: b = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT_CDP}'); break
            except Exception: time.sleep(0.5)
        else: raise SystemExit('Electron did not start')
        p = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('shelf://app/index.html'))
        p.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
        probe = p.evaluate("fetch('https://reader.example/img/1/1.jpg').then(r=>r.status).catch(e=>String(e))")
        if probe != 200 or blocked: raise SystemExit(f'Host mapping not active ({probe}).')
        status = lambda: p.inner_text('#status')
        def start(timeout=180):
            p.click('#start'); p.wait_for_timeout(500)
            p.wait_for_function("()=>document.getElementById('stop').disabled", timeout=timeout * 1000)
            p.wait_for_timeout(200); return status()
        def scan():
            p.click('#scan'); p.wait_for_timeout(500)
            p.wait_for_function("()=>!document.getElementById('settings').disabled", timeout=120000); p.wait_for_timeout(200)
        def shot(name): p.screenshot(path=str(shots / f'{name}.png'), full_page=True)
        def misses(): return p.evaluate('[...window.__shelfMisses]')
        all_misses = set()

        # 1. First screen.
        p.wait_for_timeout(500)
        check('page language is Vietnamese', p.evaluate('document.documentElement.lang') == 'vi')
        check('header: Trình duyệt, Dùng trang Edge, English switch',
              [p.inner_text(s) for s in ('#browserToggle', '#useEdge', '#langToggle')] == ['Trình duyệt', 'Dùng trang Edge', 'English'])
        check('headings and buttons translated', p.inner_text('h1') == 'Tạo sách Kindle' and p.inner_text('#start') == 'Tạo AZW3'
              and status() == 'Sẵn sàng' and p.inner_text('#h-pages') == 'Trang' and p.inner_text('#reader') == 'Hiện trang đọc',
              f"{p.inner_text('h1')} | {p.inner_text('#start')} | {status()}")
        check('select options translated', p.locator('#wide option').all_inner_texts()[0] == 'Giữ trang ngang'
              and p.locator('#bookMode option').all_inner_texts() == ['Mỗi chương một cuốn', 'Gộp tất cả vào một cuốn'])
        shot('1-start'); all_misses |= set(misses())
        p.click('#browserToggle')
        for _ in range(60):
            try:
                if json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT_EDGE}/json/list', timeout=3)): break
            except Exception: pass
            time.sleep(0.5)

        # 2. Local images to EPUB.
        p.check('#srcFiles'); p.set_input_files('#local', [str(local / n) for n in ('1.jpg', '2.png', '3.webp', '10.png')])
        p.select_option('#format', 'epub'); p.select_option('#bookMode', 'chapter')
        check('file hint translated', p.inner_text('#fileHint').startswith('Mỗi PDF là một chương'), p.inner_text('#fileHint'))
        st = start()
        check('local images: status "Xong · đã lưu 1, bỏ qua 0"', st == 'Xong · đã lưu 1, bỏ qua 0', st)
        check('log lines translated', 'trang' in p.inner_text('#log') and 'pages' not in p.inner_text('#log'), p.inner_text('#log'))
        shot('2-local'); all_misses |= set(misses())

        # 3. PDF preview caption and the PDF-to-PDF hint.
        p.set_input_files('#local', [str(Path('work/epub30/Mixed.pdf').resolve())]); p.wait_for_timeout(2000)
        cap = p.inner_text('#caption')
        check('PDF preview caption in Vietnamese', re.match(r'Trang \d+/4 · (Ngang|Dọc)', cap) is not None , cap)
        check('PDF status in Vietnamese', re.search(r'1 PDF · Mixed\.pdf: \d+ trang, \d+ trang ngang', status()) is not None, status())
        p.select_option('#format', 'pdf')
        check('PDF source hint in Vietnamese', p.inner_text('#fileHint') == 'PDF chỉ lưu được thành Kindle EPUB, Kindle AZW3 hoặc ZIP ảnh Kindle.', p.inner_text('#fileHint'))
        shot('3-pdf'); all_misses |= set(misses())

        # 4. Hinettruyen list, a bad range, then one chapter.
        p.goto('shelf://app/index.html#' + 'https%3A%2F%2Fhinettruyen.com%2Ftruyen-tranh%2Ftest-hi%2Fchuong-2'); p.wait_for_timeout(400)
        check('Hinettruyen access hint translated', p.inner_text('#access').startswith('Hinettruyen · Lưu trang'), p.inner_text('#access'))
        check('list button translated', p.inner_text('#scan') == 'Tải danh sách chương')
        scan()
        check('list status: "Tìm thấy 5 chương..."', status() == 'Tìm thấy 5 chương. Hãy đánh dấu các chương bạn muốn.', status())
        check('picker hint: "Đã chọn 1/5 chương"', p.inner_text('#pickerHint') == 'Đã chọn 1/5 chương', p.inner_text('#pickerHint'))
        check('picker buttons translated', p.locator('article .bar button').all_inner_texts() == ['Áp dụng', 'Chọn tất cả', 'Bỏ chọn'],
              str(p.locator('article .bar button').all_inner_texts()))
        p.fill('article .bar input', 'abc'); p.click('article .bar button >> nth=0')
        check('bad range error translated', status() == 'Nhập khoảng chương, ví dụ 1-5, 8, 129.1', status())
        p.fill('article .bar input', '1.5'); p.click('article .bar button >> nth=0')
        p.select_option('#format', 'epub'); p.select_option('#bookMode', 'chapter')
        shot('4-hi-list')
        st = start()
        check('Hinettruyen chapter 1.5: "Xong · đã lưu 1, bỏ qua 0"', st == 'Xong · đã lưu 1, bỏ qua 0', st + ' ' + p.inner_text('#log'))
        all_misses |= set(misses())

        # 5. Any reader: an error, then a one-book run.
        p.goto('shelf://app/index.html#https%3A%2F%2Freader.example%2Fmanga%2Fdemo%2Fchapter-1'); p.wait_for_timeout(400)
        p.fill('#first', '2'); p.fill('#last', '1')
        st = start()
        check('error message translated: "Tạm dừng · Chương cuối..."', st == 'Tạm dừng · Chương cuối phải lớn hơn hoặc bằng chương đầu.', st)
        check('resume hint in the log translated', 'Bấm bắt đầu lại để tiếp tục' in p.inner_text('#log'), p.inner_text('#log'))
        p.fill('#first', '1'); p.fill('#last', '1'); p.select_option('#bookMode', 'one')
        check('one-book button "Tạo một EPUB"', p.inner_text('#start') == 'Tạo một EPUB', p.inner_text('#start'))
        st = start()
        check('one book: "Xong · Một EPUB, 1 chương, 4 trang"', st == 'Xong · Một EPUB, 1 chương, 4 trang', st + ' ' + p.inner_text('#log'))
        shot('5-reader'); all_misses |= set(misses())

        # 6. Nothing English left, apart from names that come from the sites.
        site_names = {'demo', 'test-hi', 'Test Hi'}
        left = sorted(m for m in all_misses if m not in site_names)
        print('Untranslated (site names allowed):', sorted(all_misses))
        check('no untranslated English text', not left, str(left))

        # 7. The language switch.
        p.click('#langToggle'); p.wait_for_load_state(); p.wait_for_timeout(800)
        check('switch to English', p.evaluate('document.documentElement.lang') == 'en' and p.inner_text('h1') == 'Make a Kindle book'
              and p.inner_text('#langToggle') == 'Tiếng Việt' and p.inner_text('#browserToggle') == 'Browser', p.inner_text('h1'))
        p.click('#langToggle'); p.wait_for_load_state(); p.wait_for_timeout(800)
        check('switch back to Vietnamese', p.inner_text('h1') == 'Tạo sách Kindle' and p.inner_text('#langToggle') == 'English')
        b.close()
finally:
    proc.terminate(); time.sleep(2)
    subprocess.run(['powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | "
                    "Where-Object { $_.CommandLine -like '*test-desktop-vi*Edge reader*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"])
    try: proc.wait(10)
    except Exception: proc.kill()
failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed', 'FAILED: ' + ', '.join(failed) if failed else '')
sys.exit(1 if failed else 0)
