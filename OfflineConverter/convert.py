"""Offline image-folder to Kindle PDF converter. Run with --help for options."""
import argparse
import re
import sys
import tempfile
from io import BytesIO
from pathlib import Path

import numpy as np
import pypdfium2 as pdf
from PIL import Image, ImageOps, ImageEnhance
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

FORMATS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}


def natural(path):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", path.name.casefold())]


def images(folder):
    return sorted((p for p in folder.iterdir() if p.is_file()
                   and p.suffix.lower() in FORMATS and not p.name.startswith(".")), key=natural)


def load(path, opt):
    with Image.open(path) as src:
        im = ImageOps.exif_transpose(src)
        if "A" in im.getbands() or "transparency" in im.info:
            rgba = im.convert("RGBA")
            im = Image.new("RGB", rgba.size, "white")
            im.paste(rgba, mask=rgba.getchannel("A"))
        im = im.convert("RGB" if opt.color else "L")
        if im.width > opt.width:
            im = im.resize((opt.width, max(1, round(im.height*opt.width/im.width))),
                           Image.Resampling.LANCZOS)
        return im


def paginate(parts, opt):
    """Minimize cut detail and wasted space jointly across a group of strips."""
    a = np.concatenate(parts)
    w = a.shape[1]
    target = max(1, round(w * opt.height / opt.width))
    gray = a if a.ndim == 2 else np.asarray(Image.fromarray(a).convert("L"))
    if not opt.keep_gaps:
        # Only shorten long, nearly uniform light or dark runs.
        keep = np.ones(len(a), dtype=bool)
        pad = max(1, round(w * .048))
        for mask in (gray.min(1) > 246, gray.max(1) < 9):
            edges = np.flatnonzero(np.diff(np.r_[False, mask, False]))
            for start, end in edges.reshape(-1, 2):
                if end-start > 2*pad:
                    keep[start+pad:end-pad] = False
        if not keep.all():
            a, gray = a[keep], gray[keep]
    n = len(a)
    if n <= target:
        yield Image.fromarray(a)
        return
    detail = []
    for pos in range(0, n, 512):
        rows = gray[pos:pos+512]
        edges = np.abs(np.diff(rows.astype(np.int16), axis=1))
        detail.append(np.minimum(1, rows.std(1)/12) +
                      np.minimum(4, (edges > 40).sum(1)/8))
    kernel = min(n, max(1, round(w*.019)))
    cost = np.convolve(np.concatenate(detail), np.ones(kernel)/kernel, "same")
    step = max(1, target//200)
    y = np.r_[np.arange(0, n, step), n]
    best = np.zeros(len(y))
    prev = np.zeros(len(y), dtype=int)
    for j in range(1, len(y)):
        k = max(0, j-round(1.30*target/step))
        h = (y[j]-y[k:j])/target
        scores = (best[k:j] + 1 + ((h-.95)/.4)**2 +
                  np.maximum(0, (h-1)/.185)**2 + np.maximum(0, (.48-h)/.13)**2)
        i = scores.argmin()
        prev[j] = k+i
        best[j] = scores[i] + (0 if y[j] == n else 8*cost[y[j]])
    cuts = [n]
    j = len(y)-1
    while j:
        j = prev[j]
        cuts.append(y[j])
    cuts.reverse()
    overlap = round(target*.06)
    for low, high in zip(cuts, cuts[1:]):
        if low and cost[low] > .15:
            low = max(0, low-overlap)
        if high < n and cost[high] > .15:
            high = min(n, high+overlap)
        yield Image.fromarray(a[low:high])


def pages(files, opt):
    parts = []
    pixels = 0
    for path in files:
        im = load(path, opt)
        if opt.pages:
            yield im
            continue
        # Bound working memory. At a batch boundary retain the final page
        # so the next strip can join it, unless the source width changes.
        if parts and parts[0].shape[1] != im.width:
            yield from paginate(parts, opt)
            parts, pixels = [], 0
        parts.append(np.asarray(im))
        pixels += im.width*im.height
        if pixels >= 16000000:
            last = None
            for piece in paginate(parts, opt):
                if last is not None:
                    yield last
                last = piece
            parts = [np.asarray(last)]
            pixels = last.width*last.height
    if parts:
        yield from paginate(parts, opt)


def convert(chapters, dest, opt):
    if dest.exists() and not opt.force:
        print("Skipping existing", dest.name)
        return
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        pending = Path(tmp)/"pending.pdf"
        width, height = opt.width*.24, opt.height*.24
        c = Canvas(str(pending), pagesize=(width, height))
        c.setTitle(dest.stem)
        count = 0
        for folder, files in chapters:
            print(f"{folder.name} - {len(files)} images", flush=True)
            bookmark = f"chapter-{count}"
            c.bookmarkPage(bookmark)
            c.addOutlineEntry(folder.name, bookmark)
            for im in pages(files, opt):
                if opt.contrast != 1:
                    im = ImageEnhance.Contrast(im).enhance(opt.contrast)
                scale = min(width/im.width, height/im.height)
                w, h = im.width*scale, im.height*scale
                data = BytesIO()
                im.save(data, "JPEG", quality=94, optimize=True)
                data.seek(0)
                c.drawImage(ImageReader(data), (width-w)/2, (height-h)/2, w, h)
                c.showPage()
                count += 1
        c.save()
        # Verify every page can be rendered before publishing the PDF.
        with pdf.PdfDocument(pending) as doc:
            if len(doc) != count or not count:
                raise ValueError("Unexpected page count")
            for idx in range(count):
                page = doc[idx]
                bitmap = page.render(scale=100/height)
                bitmap.close()
                page.close()
        pending.replace(dest)
        print(f"Saved {dest} ({count} pages)", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path, help="Image folder or parent of chapter folders")
    parser.add_argument("--out", type=Path, help="Output directory (default: Kindle-PDF inside input)")
    parser.add_argument("--size", default="1080x1440", help="Portrait screen in pixels, e.g. 1072x1448")
    parser.add_argument("--color", action="store_true", help="Keep color instead of grayscale")
    parser.add_argument("--pages", action="store_true", help="One complete image per page for scanned manga")
    parser.add_argument("--keep-gaps", action="store_true", help="Preserve long blank spaces")
    parser.add_argument("--contrast", type=float, default=1, help="Contrast multiplier, e.g. 1.08")
    parser.add_argument("--combine", action="store_true", help="One bookmarked PDF for all chapters")
    parser.add_argument("--force", action="store_true", help="Replace same-name PDFs after verification")
    opt = parser.parse_args()
    if not opt.folder:
        from tkinter import Tk, filedialog
        root = Tk()
        root.withdraw()
        selected = filedialog.askdirectory(title="Select images or a folder of chapters")
        root.destroy()
        if not selected:
            return 0
        opt.folder = Path(selected)
    if not re.fullmatch(r"\d{3,4}x\d{3,4}", opt.size):
        parser.error("Use WIDTHxHEIGHT, e.g. 1080x1440")
    opt.width, opt.height = map(int, opt.size.split("x"))
    if not (300 <= opt.width <= opt.height <= 5000 and opt.height <= 2*opt.width):
        parser.error("Choose portrait dimensions from 300 to 5000 pixels, up to 2:1")
    if not .1 <= opt.contrast <= 3:
        parser.error("Contrast must be between 0.1 and 3")
    folder = opt.folder.resolve()
    if not folder.is_dir():
        parser.error("Input folder not found")
    out = (opt.out or folder/"Kindle-PDF").resolve()
    chapters = []
    for sub in sorted(folder.iterdir(), key=natural):
        if sub.is_dir() and sub.resolve() != out and not sub.name.startswith("."):
            files = images(sub)
            if files:
                chapters.append((sub, files))
    if not chapters:
        files = images(folder)
        if not files:
            parser.error("No supported images in the folder or its immediate subfolders")
        chapters = [(folder, files)]
    elif images(folder):
        print("Using chapter subfolders only. Ignoring loose images in the parent.")
    out.mkdir(parents=True, exist_ok=True)
    jobs = [(chapters, folder.name+" - Volume")] if opt.combine else [
        ([chapter], chapter[0].name) for chapter in chapters]
    errors = 0
    for group, title in jobs:
        try:
            convert(group, out/(title+".pdf"), opt)
        except Exception as exc:
            print(f"FAILED {title}: {exc}", file=sys.stderr)
            errors += 1
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
