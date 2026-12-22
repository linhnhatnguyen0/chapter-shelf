def font(n):
    try: return ImageFont.load_default(size=n)
    except TypeError: return ImageFont.load_default()
def picture(w, h, text, color, fmt='JPEG'):
    im = Image.new('RGB', (w, h), color); dr = ImageDraw.Draw(im)
    for y in range(0, h, 400):
        dr.text((40, y + 40), text, fill='white', font=font(120))
    dr.rectangle([0, 0, w - 1, h - 1], outline='black', width=6)
    b = io.BytesIO(); im.save(b, fmt, quality=90); return b.getvalue()

# Local images, deliberately named so text sorting would put 10 before 2.
local = d / 'local'; local.mkdir()
(local / '1.jpg').write_bytes(picture(800, 3000, 'ONE', '#b5462f'))
(local / '2.png').write_bytes(picture(800, 1200, 'TWO', '#2f6cb5', 'PNG'))
(local / '3.webp').write_bytes(picture(1600, 900, 'THREE wide', '#3b8a4a', 'WEBP'))
(local / '10.png').write_bytes(picture(800, 1200, 'TEN', '#7a3bb0', 'PNG'))

IMG = {}
def img(key, text, color, w=800, h=1300):
    if key not in IMG: IMG[key] = picture(w, h, text, color)
    return IMG[key]
html = lambda body: '<!doctype html><meta charset=utf-8><title>t</title>' + body
# Series covers. LOGO is offered as the page image by one site and must be refused.
COVER = {'dao': '#c01080', 'hi': '#10a0c0', 'list': '#e0a000'}
def cover(key): return img('cover ' + key, '', COVER[key], 400, 600)
hits = {}
def fulfill(route, body, ctype):
    route.fulfill(status=200, body=body, headers={'content-type': ctype, 'cache-control': 'no-store'})

# Daomeoden mock: one series, chapters 1, 2, 2.5 and two different chapter 3s.
CH = [('1', '100-0'), ('2', '101-0'), ('2.5', '102-0'), ('3', '103-0'), ('3', '104-0')]
def dao(route):
    path = route.request.url.split('daomeoden.net', 1)[1]
    if path.rstrip('/') == '/truyen-tranh/test-series':
        links = ''.join(f'<a href="/doc-truyen-tranh/test-series/chuong-{n}-{i}">Chương {n}</a>' for n, i in CH)
        return fulfill(route, html('<meta property="og:image" content="https://s1.imggo.net/logo.png"><h1>Test Series</h1><div class="thumb"><img alt="Test Series" src="https://s1.imggo.net/cover/dao.jpg"></div><a href="/truyen-tranh/other"><img alt="Other" class="cover" src="https://s1.imggo.net/cover/other.jpg"></a>' + links + '<a href="/other">x</a>'), 'text/html')
    mm = re.match(r'/doc-truyen-tranh/test-series/chuong-([\d.]+)-(\d+-0)$', path)
    if mm:
        n, i = mm.groups()
        imgs = ''.join(f'<img alt="Test - Chương {n} - Trang {j}" src="https://s1.imggo.net/books/{i}/{j}.jpg">' for j in (1, 2, 3))
        return fulfill(route, html(imgs), 'text/html')
    route.fulfill(status=404, body='no')
def imggo(route):
    url = route.request.url
    hits[url] = hits.get(url, 0) + 1
    if url.endswith('/cover/dao.jpg'): return fulfill(route, cover('dao'), 'image/jpeg')
    if url.endswith('/cover/other.jpg'): return fulfill(route, img('other', '', '#404040', 400, 600), 'image/jpeg')
    if url.endswith('/logo.png'): return fulfill(route, img('logo', 'LOGO', '#222222', 600, 200), 'image/jpeg')
    if url.endswith('/102-0/2.jpg') and route.request.resource_type == 'fetch' and hits[url] == 1:
        return route.fulfill(status=503, body='busy')          # retry test
    mm = re.search(r'/books/(\d+)-0/(\d)\.jpg', url)
    return fulfill(route, img(url, f'C{mm.group(1)} P{mm.group(2)}', '#%02x5a7a' % (int(mm.group(1)) % 256)), 'image/jpeg')

# NetTruyenUS mock: 3 images, the extension's first fetch of image 2 fails once.
def net(route):
    mm = re.search(r'-chap-(\d+)$', route.request.url)
    if not mm: return route.fulfill(status=404, body='no')
    imgs = ''.join(f'<img src="https://api.khotruyen.site/api/assets/{j}/content">' for j in (1, 2, 3))
    fulfill(route, html(f'<div class="reading-detail"><div class="page-chapter">{imgs}</div></div>'), 'text/html')
def khotruyen(route):
    url = route.request.url; hits[url] = hits.get(url, 0) + 1
    fetches = hits.setdefault(url + '#fetch', 0)
    if route.request.resource_type == 'fetch':
        hits[url + '#fetch'] += 1
        if url.endswith('/2/content') and fetches == 0: return route.fulfill(status=500, body='err')
    j = re.search(r'/assets/(\d)/', url).group(1)
    fulfill(route, img('net' + j, 'NET ' + j, '#8a6d1f'), 'image/jpeg')

# Generic reader mock (auto mode), chapters 1-2 linked by "Next".
def reader(route):
    lp = route.request.url.split('reader.example', 1)[1]
    if re.match(r'/manga/list(/chapter-\d+)?/?$', lp): return reader_list(route, lp)
    mm = re.search(r'/manga/demo/chapter-(\d+)$', route.request.url)
    if mm:
        n = int(mm.group(1))
        imgs = ''.join(f'<img alt="Demo - Chapter {n} - Trang {j}" src="https://reader.example/img/{n}/{j}.jpg">' for j in (1, 2, 3, 4))
        nxt = f'<a href="/manga/demo/chapter-{n+1}">Next chapter</a>' if n < 3 else ''
        return fulfill(route, html('<article class="reader-content">' + imgs + '</article>' + nxt), 'text/html')
    if lp == '/cover/list.jpg': return fulfill(route, cover('list'), 'image/jpeg')
    mm = re.search(r'/img/(\d)/(\d)\.jpg$', route.request.url)
    if mm: return fulfill(route, img('g' + mm.group(0), f'G{mm.group(1)}-{mm.group(2)}', '#1f6f8a'), 'image/jpeg')
    route.fulfill(status=404, body='no')

# Hinettruyen mock (3.1.1 list): the series list shows chapters 3 and 2, and its
# "Xem thêm" button adds 1.5, 1 and 0 a moment later. The synopsis has its own
# "Xem thêm" link to another page, which must not be followed.
HI_MORE = ['1.5', '1', '0']
def hinet(route):
    path = route.request.url.split('hinettruyen.com', 1)[1]
    hits['hi ' + path] = hits.get('hi ' + path, 0) + 1
    if path.rstrip('/') == '/truyen-tranh/test-hi':
        rows = ''.join(f'<a href="/truyen-tranh/test-hi/chuong-{n}">Chương {n}</a>' for n in ('3', '2'))
        more = ''.join(f"<a href='/truyen-tranh/test-hi/chuong-{n}'>Chương {n}</a>" for n in HI_MORE)
        body = ('<h1>Test Hi</h1><img alt="Test Hi" src="https://i1.kcgsbok.com/hi/cover.jpg"><div class="summary">Story <a class="view-more" href="/synopsis-page">Xem thêm</a></div>'
                '<a href="/truyen-tranh/test-hi/chuong-99">Newest elsewhere</a>'
                f'<div class="list-chapter" id="lc">{rows}<button class="view-more hidden" type="button">Xem thêm</button></div>'
                '<script>document.querySelector("#lc .view-more").onclick=e=>{const b=e.currentTarget;'
                f'setTimeout(()=>{{b.insertAdjacentHTML("beforebegin",{json.dumps(more)});b.style.display="none"}},900)}}</script>')
        return fulfill(route, html(body), 'text/html')
    mm = re.match(r'/truyen-tranh/test-hi/chuong-(\d+(?:\.\d+)?)$', path)
    if mm:
        n = mm.group(1)
        imgs = ''.join(f'<img alt="Test Hi chương {n} ảnh số {j}" src="https://i1.kcgsbok.com/hi/{n}/{j}.jpg">' for j in (1, 2, 3))
        return fulfill(route, html('<div class="reading">' + imgs + '</div>'), 'text/html')
    route.fulfill(status=404, body='no')
def kcgsbok(route):
    if route.request.url.endswith('/hi/cover.jpg'): return fulfill(route, cover('hi'), 'image/jpeg')
    mm = re.search(r'/hi/([\d.]+)/(\d)\.jpg$', route.request.url)
    if not mm: return route.fulfill(status=404, body='no')
    fulfill(route, img('hi' + mm.group(0), f'HI {mm.group(1)}-{mm.group(2)}', '#6a3b8a'), 'image/jpeg')

# Generic reader with a series page (3.1 list discovery from a chapter link).
def reader_list(route, path):
    if path.rstrip('/') == '/manga/list':
        links = ''.join(f'<a href="/manga/list/chapter-{n}">Chapter {n}</a>' for n in (1, 2, 3))
        return fulfill(route, html('<meta property="og:image" content="/cover/list.jpg"><h1>List Series</h1>' + links), 'text/html')
    n = int(re.search(r'chapter-(\d+)$', path).group(1))
    imgs = ''.join(f'<img alt="List - Chapter {n} - Trang {j}" src="https://reader.example/img/{n}/{j}.jpg">' for j in (1, 2, 3))
    return fulfill(route, html('<nav class="breadcrumb"><a href="/">Home</a><a href="/manga/list">List Series</a></nav>'
                               '<article class="reader-content">' + imgs + '</article>'), 'text/html')

# Every hostname resolves to this local HTTPS server (see --host-resolver-rules),
# so no request can reach the real sites. Handlers keep the route-style API.
import ssl, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class Req:
    def __init__(s, url, kind): s.url, s.resource_type = url, kind
class Route:
    def __init__(s, h, url):
        dest = h.headers.get('Sec-Fetch-Dest', '')
        s.h, s.request = h, Req(url, {'image': 'image', 'document': 'document'}.get(dest, 'fetch'))
    def fulfill(s, status=200, body=b'', headers=None):
        body = body.encode() if isinstance(body, str) else body
        s.h.send_response(status)
        for k, v in (headers or {}).items(): s.h.send_header(k, v)
        s.h.send_header('Content-Length', str(len(body))); s.h.end_headers(); s.h.wfile.write(body)
HANDLERS = [(re.compile(r'^daomeoden\.net$'), dao), (re.compile(r'^[a-z0-9-]+\.imggo\.net$'), imggo),
            (re.compile(r'^nettruyenus\.monster$'), net), (re.compile(r'^api\.khotruyen\.site$'), khotruyen),
            (re.compile(r'^reader\.example$'), reader), (re.compile(r'^(www\.)?hinettruyen\.com$'), hinet),
            (re.compile(r'^[a-z0-9-]+\.kcgsbok\.com$'), kcgsbok)]
blocked = []
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        host = self.headers.get('Host', '').split(':')[0]
        url = 'https://' + host + self.path
        for rx, fn in HANDLERS:
            if rx.match(host): return fn(Route(self, url))
        blocked.append(url); Route(self, url).fulfill(status=404, body='blocked')
    def log_message(self, *a): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain('work/certs22/cert.pem', 'work/certs22/key.pem')
server.socket = tls.wrap_socket(server.socket, server_side=True)
threading.Thread(target=server.serve_forever, daemon=True).start()
PORT = server.server_address[1]
CHROME_ARGS = [f'--host-resolver-rules=MAP * 127.0.0.1:{PORT}, EXCLUDE localhost', '--ignore-certificate-errors']
