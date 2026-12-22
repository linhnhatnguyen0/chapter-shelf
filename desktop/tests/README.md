# Desktop tests

End-to-end tests for the desktop app. Every website is replaced by a local HTTPS
mock server (`_mocks_desktop.py`), and the tests stop before doing anything if
that mapping is not active.

- `test-desktop311.py`: 53 checks in English (local files, NetTruyenUS, any
  reader, Daomeoden, Hinettruyen and any-reader chapter lists, PDFs, the Edge window).
- `test-desktop-vi.py`: 24 checks of the Vietnamese interface, including that no
  English text is left untranslated.
- `test-ext-vi.py`: 31 checks of the Chrome extension in Vietnamese (headless
  Chromium with the unpacked extension, same mock sites), then the English switch.

They were written in the original workspace and still use its paths: they run
from the folder above `outputs/` and expect `work/venv` (Python with Playwright
and Pillow), a self-signed certificate in `work/certs22/` (not committed) and a
sample PDF at `work/epub30/Mixed.pdf`. Set `SHELF_TEST_EXE` to the path of a
built `Chapter Shelf.exe` to test a packaged build.

`test-azw3.py` runs the real extension and the real desktop app on local files
and reads the AZW3 back with `check_azw3.py`. Add `extension` or `desktop` to run
one half; the halves can run at the same time. `test-cover.py extension` and
`test-cover.py desktop` check series covers, the page 1 fallback and the picker.
