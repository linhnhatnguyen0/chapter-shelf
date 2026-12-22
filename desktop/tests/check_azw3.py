"""Reads an AZW3 back the way a reader does and checks every structure azw3.js writes.
Usage: python check_azw3.py book.azw3   (needs Pillow). Written from the format, not from azw3.js."""
import io, re, struct, sys
sys.stdout.reconfigure(encoding='utf-8')
from PIL import Image

def u32(b, o): return struct.unpack_from('>I', b, o)[0]
def u16(b, o): return struct.unpack_from('>H', b, o)[0]
def vint(b, o):
    n = 0
    while True:
        c = b[o]; o += 1; n = n << 7 | c & 127
        if c & 128: return n, o

def index(recs, at):
    """Returns [(name, {tag: [values]})] and the string lookup."""
    h = recs[at]; assert h[:4] == b'INDX' and u32(h, 20) and u32(h, 28) == 65001
    n, total, nstr, tx = u32(h, 24), u32(h, 36), u32(h, 52), u32(h, 180)
    assert h[tx:tx+4] == b'TAGX' and u32(h, tx+8) == 1
    tags = [tuple(h[i:i+4]) for i in range(tx+12, tx+u32(h, tx+4), 4)]
    assert tags.pop() == (0, 0, 0, 1)
    idxt = u32(h, 20); assert h[idxt:idxt+4] == b'IDXT'
    out = []
    for r in range(n):
        d = recs[at+1+r]; assert d[:4] == b'INDX' and u32(d, 12) == 1 and len(d) <= 65536
        t, cnt = u32(d, 20), u32(d, 24); assert d[t:t+4] == b'IDXT'
        pos = [u16(d, t+4+2*i) for i in range(cnt)]
        for p in pos:
            name = d[p+1:p+1+d[p]].decode(); o = p+1+d[p]; ctl = d[o]; o += 1; vals = {}
            for tag, per, mask, _ in tags:
                if ctl & mask:
                    c = (ctl & mask) // (mask & -mask); v = []
                    for _ in range(c*per): x, o = vint(d, o); v.append(x)
                    vals[tag] = v
            out.append((name, vals))
        g = u16(h, idxt+4+2*r)   # last name and entry count per data record
        assert h[g+1:g+1+h[g]].decode() == name and u16(h, g+1+h[g]) == cnt
    assert len(out) == total and [x[0] for x in out] == sorted(x[0] for x in out)
    base = at+1+n
    def text(off):
        rec = recs[base + (off >> 16)]; ln, o = vint(rec, off & 65535); return rec[o:o+ln].decode()
    assert at+1+n+nstr <= len(recs)
    return out, text

def read(path):
    raw = open(path, 'rb').read(); assert raw[60:68] == b'BOOKMOBI'
    n = u16(raw, 76); off = [u32(raw, 78+8*i) for i in range(n)] + [len(raw)]
    assert off == sorted(off) and off[0] == 78+8*n+2
    recs = [raw[a:b] for a, b in zip(off, off[1:])]; h = recs[0]
    assert h[16:20] == b'MOBI' and u32(h, 36) == 8 and u16(h, 0) == 1 and u32(h, 20) == 264
    assert h[280:284] == b'EXTH'; exth = {}; o = 292
    for _ in range(u32(h, 288)): ln = u32(h, o+4); exth[u32(h, o)] = h[o+8:o+ln]; o += ln
    assert o == 280 + u32(h, 284)
    title = h[u32(h, 84):u32(h, 84)+u32(h, 88)].decode(); assert title == exth[503].decode()
    text = b''
    for r in recs[1:1+u16(h, 8)]: assert r[-1] == 0 and len(r) <= 4097; text += r[:-1]
    assert len(text) == u32(h, 4)
    f = recs[u32(h, 192)]; assert f[:4] == b'FDST'
    flows = [text[u32(f, 12+8*i):u32(f, 16+8*i)] for i in range(u32(f, 8))]; assert b''.join(flows) == text
    assert recs[u32(h, 200)][:4] == b'FCIS' and recs[u32(h, 208)][:4] == b'FLIS' and recs[-1] == b'\xe9\x8e\r\n'
    skel, _ = index(recs, u32(h, 252)); chunk, names = index(recs, u32(h, 248)); ncx, labels = index(recs, u32(h, 244))
    first = u32(h, 108); pages = []; ci = 0; end = 0
    for i, (_, v) in enumerate(skel):
        start, length = v[6][:2]; assert start == end; s = flows[0][start:start+length]; at = start+length
        for _ in range(v[1][0]):
            name, c = chunk[ci]; ins = int(name)-start; body = flows[0][at:at+c[6][1]]
            sel = re.fullmatch(r"P-//\*\[@aid='(\w+)'\]", names(c[2][0]))[1]
            assert s[:ins].endswith(b'<body aid="%s">' % sel.encode()) and c[3] == [i] and c[4] == [ci]
            s = s[:ins]+body+s[ins:]; at += c[6][1]; ci += 1
        end = at
        import xml.dom.minidom; xml.dom.minidom.parseString(s)
        k = int(re.search(rb'kindle:embed:(\w+)', s)[1], 32); im = Image.open(io.BytesIO(recs[first+k-1])); im.load()
        w, hh = map(int, re.search(rb'width=(\d+), height=(\d+)', s).groups())
        assert im.format == 'JPEG' and im.size == (w, hh) and k == i+1
        pages.append(im.size)
    assert end == len(flows[0]) and ci == len(chunk) and u32(exth[125], 0) == len(pages)+2
    cover, thumb = u32(exth[201], 0), u32(exth[202], 0); assert (cover, thumb) == (len(pages), len(pages)+1)   # never a page
    for k in (cover, thumb): Image.open(io.BytesIO(recs[first+k])).load()
    toc = [(labels(v[3][0]), v[6][0]) for _, v in ncx]
    for (_, v) in ncx: assert v[1][0] == int(chunk[v[6][0]][0])
    return dict(title=title, cover=recs[first+cover], pages=pages, jpegs=recs[first:first+len(pages)], toc=toc, exth={k: exth[k].decode() for k in (122, 123, 124, 126, 127, 128, 524, 525, 527)})

if __name__ == '__main__':
    r = read(sys.argv[1]); print('OK', r['title'], '|', len(r['pages']), 'pages', sorted(set(r['pages'])), '|', r['toc'][:3], r['toc'][-1], len(r['toc']), r['exth'])
