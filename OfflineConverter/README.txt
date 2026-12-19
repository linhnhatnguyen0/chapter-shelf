Kindle Converter for Windows
============================

Extract the ZIP into a writable folder. Keep all four files together.
Requires Python 3.11 or newer with the python command available. Tested on 3.13.
Double-click Convert.cmd. First use installs the libraries in a private .venv
beside the script. After setup conversion works offline.

Pick a folder of numbered images or a parent folder like this:

My series/
  Chapter 1/
    0.jpg
    1.jpg
    2.jpg
  Chapter 2/
    0.webp
    1.webp

The PDFs go in My series/Kindle-PDF. If chapter folders are found, loose
images in the parent folder are ignored. Only one level of folders is scanned.
Use numeric filenames in reading order. Random browser cache names won't
sort correctly. Remove logos or ads before converting. Supported formats
include JPEG, PNG, WebP, BMP and TIFF (first frame only).

Defaults
--------
The default is grayscale with a 1080 x 1440 portrait aspect ratio. The script
centers images without stretching them. It downsizes wider images and keeps
narrower ones at source resolution. It joins equal-width strips, shortens
near-white and near-black gaps, and prefers page breaks in low-detail rows.
Some panels can still split. A small overlap helps preserve continuous art.
Check the first result before running a large batch.

PowerShell examples from the extracted folder
----------------------------------------------
.\Convert.cmd "D:\My series"
.\Convert.cmd "D:\My series" --combine --size 1072x1448
.\Convert.cmd "D:\My series" --pages --color --out "D:\Color PDFs"
.\Convert.cmd "D:\My series" --contrast 1.08 --keep-gaps --force

Use --pages for regular scans to keep one image per page.
Use --combine for one bookmarked volume. For many chapters, group them
into smaller volumes to limit file size and memory usage.
Use --size WIDTHxHEIGHT for your screen. The default assumes a 3:4 display.
Existing PDFs are skipped by filename, even if inputs or settings changed.
Use --force to replace them or --out to keep different versions.
On error the program reports the failed chapter and continues with the next
separate PDF. Correct the input and rerun. Exit code 1 means a job failed.
For unattended runs, supply a folder path. Run only one job per output folder.
The script processes local images only. It does not download or upload files.
