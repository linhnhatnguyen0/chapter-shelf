"""Chapter Shelf extension 3.3.1: Vietnamese interface test.
Isolated headless Chromium with the unpacked extension; every site is mocked by a local HTTPS server.
Runs real flows and checks that what the page shows is Vietnamese, then the English switch.
Any English text the translator could not handle is collected in window.__shelfMisses."""
import io, json, os, re, shutil, sys, zipfile
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
from playwright.sync_api import sync_playwright

os.environ['PLAYWRIGHT_BROWSERS_PATH'] = str(Path('work/browsers').resolve())
SRC = Path(os.environ.get('SHELF_EXT', 'chapter-shelf/extension')).resolve()
d = Path('work/test-ext-vi').resolve()
shutil.rmtree(d, ignore_errors=True); d.mkdir()
shots = d / 'shots'; shots.mkdir()
exec(Path('work/_mocks_desktop.py').read_text('utf8'))

ext = d / 'ext'
shutil.copytree(SRC, ext)
m = json.loads((ext / 'manifest.json').read_text('utf8'))
m['host_permissions'] = ['https://*/*']          # pre-granted so no prompt appears
m['permissions'] += m.pop('optional_permissions')
(ext / 'manifest.json').write_text(json.dumps(m), 'utf8')

results = []
def check(name, ok, info=''):
    results.append((name, ok)); print(('PASS ' if ok else 'FAIL ') + name, info, flush=True)

with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(str(d / 'profile'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', *CHROME_ARGS], downloads_path=d,
        viewport={'width': 1280, 'height': 900})
    try:
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=12000)
        base = sw.url.replace('open.js', '')
        p = ctx.new_page()
        p.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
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
        def open_page(link=''):
            p.goto(base + 'index.html' + ('#' + link.replace(':', '%3A').replace('/', '%2F') if link else '')); p.wait_for_timeout(400)
        all_misses = set()

        # 1. First screen: Vietnamese by default.
        open_page()
        check('extension version 3.3.1', p.evaluate('chrome.runtime.getManifest().version') == '3.3.1')
        check('page language is Vietnamese', p.evaluate('document.documentElement.lang') == 'vi')
        check('header has the English switch only', p.locator('.nav__link').all_inner_texts() == ['English'], str(p.locator('.nav__link').all_inner_texts()))
        check('headings and buttons translated', p.inner_text('h1') == 'Tạo sách Kindle' and p.inner_text('#start') == 'Tạo AZW3'
              and status() == 'Sẵn sàng' and p.inner_text('#h-pages') == 'Trang' and p.inner_text('#reader') == 'Hiện tab đọc',
              f"{p.inner_text('h1')} | {p.inner_text('#start')} | {status()} | {p.inner_text('#reader')}")
        check('Chrome wording kept for the reader tab', p.inner_text('#where').startswith('Giữ tab này mở.'), p.inner_text('#where'))
        check('select options translated', p.locator('#wide option').all_inner_texts()[0] == 'Giữ trang ngang'
              and p.locator('#bookMode option').all_inner_texts() == ['Mỗi chương một cuốn', 'Gộp tất cả vào một cuốn'])
        check('toolbar title from _locales', p.evaluate('chrome.action.getTitle({})') in ('Open Chapter Shelf', 'Mở Chapter Shelf'),
              p.evaluate('chrome.action.getTitle({})'))
        vi_msgs = json.loads((ext / '_locales/vi/messages.json').read_text('utf8'))
        check('Vietnamese store text present', vi_msgs['actionTitle']['message'] == 'Mở Chapter Shelf')
        shot('1-start'); all_misses |= set(misses())

        # 2. Local images to EPUB.
        p.check('#srcFiles'); p.set_input_files('#local', [str(local / n) for n in ('1.jpg', '2.png', '3.webp', '10.png')])
        p.select_option('#format', 'epub'); p.select_option('#bookMode', 'chapter')
        check('file hint translated', p.inner_text('#fileHint').startswith('Mỗi PDF là một chương'), p.inner_text('#fileHint'))
        st = start()
        check('local images: "Xong · đã lưu 1, bỏ qua 0"', st == 'Xong · đã lưu 1, bỏ qua 0', st)
        check('log lines translated', 'trang' in p.inner_text('#log') and 'pages' not in p.inner_text('#log'), p.inner_text('#log'))
        shot('2-local'); all_misses |= set(misses())

        # 3. Daomeoden series list, then two chapters.
        open_page('https://daomeoden.net/truyen-tranh/test-series')
        check('Daomeoden hint translated', p.inner_text('#access').startswith('Daomeoden · daomeoden.net và'), p.inner_text('#access'))
        scan()
        check('Daomeoden list: "Tìm thấy N chương..."', re.fullmatch(r'Tìm thấy \d+ chương\. Hãy đánh dấu các chương bạn muốn\.', status()) is not None, status())
        p.fill('article .bar input', '1-2'); p.click('article .bar button >> nth=0')
        check('picker hint: "Đã chọn 2/N chương"', re.fullmatch(r'Đã chọn 2/\d+ chương', p.inner_text('#pickerHint')) is not None, p.inner_text('#pickerHint'))
        st = start()
        check('Daomeoden chapters 1-2: "Xong · đã lưu 2, bỏ qua 0"', st == 'Xong · đã lưu 2, bỏ qua 0', st + ' ' + p.inner_text('#log')[-400:])
        shot('3-dao'); all_misses |= set(misses())

        # 4. Hinettruyen list ("Xem thêm" button) and one chapter by page capture.
        open_page('https://hinettruyen.com/truyen-tranh/test-hi/chuong-2')
        check('Hinettruyen hint names Chrome', p.inner_text('#access') == 'Hinettruyen · Chrome lưu lại trang của tab đọc. Ảnh chỉ nằm trên máy này.', p.inner_text('#access'))
        check('list button translated', p.inner_text('#scan') == 'Tải danh sách chương')
        scan()
        check('Hinettruyen list: "Tìm thấy 5 chương..."', status() == 'Tìm thấy 5 chương. Hãy đánh dấu các chương bạn muốn.', status())
        check('picker buttons translated', p.locator('article .bar button').all_inner_texts() == ['Áp dụng', 'Chọn tất cả', 'Bỏ chọn'],
              str(p.locator('article .bar button').all_inner_texts()))
        p.fill('article .bar input', 'abc'); p.click('article .bar button >> nth=0')
        check('bad range error translated', status() == 'Nhập khoảng chương, ví dụ 1-5, 8, 129.1', status())
        p.fill('article .bar input', '1.5'); p.click('article .bar button >> nth=0')
        shot('4-hi-list')
        st = start()
        check('Hinettruyen chapter 1.5: "Xong · đã lưu 1, bỏ qua 0"', st == 'Xong · đã lưu 1, bỏ qua 0', st + ' ' + p.inner_text('#log')[-400:])
        all_misses |= set(misses())

        # 5. Any reader: an error, then a one-book run.
        open_page('https://reader.example/manga/demo/chapter-1')
        p.fill('#first', '2'); p.fill('#last', '1')
        st = start()
        check('error translated: "Tạm dừng · Chương cuối..."', st == 'Tạm dừng · Chương cuối phải lớn hơn hoặc bằng chương đầu.', st)
        p.fill('#first', '1'); p.fill('#last', '2'); p.select_option('#bookMode', 'one')
        check('one-book button "Tạo một EPUB"', p.inner_text('#start') == 'Tạo một EPUB', p.inner_text('#start'))
        st = start()
        check('one book: "Xong · Một EPUB, 2 chương, 8 trang"', st == 'Xong · Một EPUB, 2 chương, 8 trang', st + ' ' + p.inner_text('#log')[-400:])
        shot('5-reader'); all_misses |= set(misses())

        # 6. The Chrome-only message for an unfinished Hinettruyen list.
        msg = 'Hinettruyen did not finish loading. Open the series in Chrome, check verification and retry Load Chapter List.'
        check('Chrome-only Hinettruyen message translated', 'Mở bộ truyện trong Chrome' in p.evaluate('s=>window.__shelfT(s)', msg))

        # 7. Nothing English left, apart from names that come from the sites.
        site_names = {'demo', 'test-hi', 'Test Hi', 'Test Series', 'test-series'}
        left = sorted(m for m in all_misses if m not in site_names)
        print('Untranslated (site names allowed):', sorted(all_misses))
        check('no untranslated English text', not left, str(left))

        # 8. The language switch: refused during a run, then English and back.
        p.evaluate("document.getElementById('settings').disabled=true")
        p.click('#langToggle'); p.wait_for_timeout(400)
        check('switch refused during a run', p.evaluate('document.documentElement.lang') == 'vi'
              and status() == 'Đang có một lượt chạy. Hãy dừng nó hoặc chờ chạy xong.', status())
        p.evaluate("document.getElementById('settings').disabled=false")
        p.click('#langToggle'); p.wait_for_load_state(); p.wait_for_timeout(800)
        check('switch to English', p.evaluate('document.documentElement.lang') == 'en' and p.inner_text('h1') == 'Make a Kindle book'
              and p.inner_text('#langToggle') == 'Tiếng Việt' and p.inner_text('#start') == 'Make AZW3' and status() == 'Ready', p.inner_text('h1'))
        shot('6-english')
        p.reload(); p.wait_for_timeout(500)
        check('English choice is remembered', p.inner_text('h1') == 'Make a Kindle book')
        p.click('#langToggle'); p.wait_for_load_state(); p.wait_for_timeout(800)
        check('switch back to Vietnamese', p.inner_text('h1') == 'Tạo sách Kindle' and p.inner_text('#langToggle') == 'English')
        check('no request left the mock server', not blocked, str(blocked[:5]))
    finally:
        ctx.close()
failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed', 'FAILED: ' + ', '.join(failed) if failed else '')
sys.exit(1 if failed else 0)
