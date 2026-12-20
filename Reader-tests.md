# Chapter Shelf 3.2.1 chapter lists

The installed extension returned 150 distinct chapters for Kagurabachi on TruyenVN and 1,246 for One Piece on TruyenQQ. These counts reflect the live lists when tested.

Run `node tests/chapter-lists.cjs` with Playwright and Chrome installed. The test opens the picker with simulated Chrome extension APIs and delayed chapter lists. It checks sorting, duplicate decimal links, gaps and direct chapter selection.

# Chapter Shelf 3.1.1 Hinettruyen checks

The integrated browser showed 380 chapter rows for Cậu Bé Của Thần Chết after expanding the chapter list, including 21 fractional entries. Đồ Đệ Của Ta Đều Là Đại Phản Phái showed 617 rows. These are counts from the live pages at the time of inspection.

Isolated Chromium tests used local fixtures with those two sets of chapter numbers, delayed expansion and separate synopsis controls. They checked linked chapter selection, ranges, and EPUB export of fractional chapters. The in-app browser does not run the installed Chrome extension.

# Chapter Shelf 3.1 picker checks

Isolated Chromium tests used local HTTPS fixtures. Hinettruyen, NetTruyenUS and a generic reader cover selecting chapters 1 and 3, exporting one EPUB with two contents entries and skipping saved chapters. Daomeoden covers fractional and duplicate numbers. Additional fixtures model Mangapill chapter IDs, WEBTOON title and episode parameters, and Pepper & Carrot language paths.

Live layouts and access requirements can change. Discovery reads the available menu or links on a single page. Check for missing chapters, especially on paginated series. NetTruyenUS discovery depends on a visible series link. No physical Kindle was used.

## Historical Chapter Shelf 2.0.1 compatibility checks

Each link opens the exact sample tested. A pass applies to that sample only. No multi-chapter ranges were tested in this run.

| Reader and sample link | Result | Observations |
|---|---|---|
| [Mangapill](https://mangapill.com/chapters/2426-10001000/kokou-no-hito-chapter-1) | Passed | 51 distinct images, 51 PDF pages with One original image per page. The default produced 47 pages. |
| [WEBTOON](https://www.webtoons.com/en/fantasy/tower-of-god/season-1-ep-0/viewer?episode_no=1&title_no=95) | Passed | 8 distinct images, 6 PDF pages. Includes the original promotional end card. |
| [Pepper & Carrot](https://www.peppercarrot.com/en/webcomic/ep01_Potion-of-Flight.html) | Passed | 4 distinct images, 3 PDF pages. |
| [TruyenGG](https://truyenggvn.com/truyen-tranh/iincho-to-furyou-kun-18589-chap-1.html) | Verification | A security check or access block prevented the test. Compatibility is unknown. |
| [NhatTruyen](https://nhattruyenqq.com/truyen-tranh/one-piece-dao-hai-tac/chuong-1202) | Verification | A security check or access block prevented the test. Compatibility is unknown. |
| [NetTruyenViet10](https://nettruyenviet10.com/truyen-tranh/toan-tri-doc-gia/chuong-0) | Verification | A security check or access block prevented the test. Compatibility is unknown. |
| [FastScan](https://fastscan.org/van-than-to-su/chuong-1) | Verification | A security check or access block prevented the test. Compatibility is unknown. |
| [Weeb Central](https://weebcentral.com/chapters/01J76XZ34W9Y0QHYHJZ8DBFJ9W) | Verification | A security check or access block prevented the test. Compatibility is unknown. |
| [NetTruyen.host](https://nettruyen.host/truyen-tranh/toan-tri-doc-gia-omniscient-reader/chuong-1) | Redirect | Changed to nettruyen.si. The original host permission did not follow. |
| [Comic DAYS](https://comic-days.com/episode/13933686331672583452) | No export | The long episode ID is now handled correctly, but no complete image group appeared. |
| [MangaFire](https://mangafire.to/read/the-general-fighting-legend.5w8o9/en/chapter-1) | No export | The page showed a series layout rather than chapter images. |
| [MANGA Plus Creators](https://mangaplus-creators.jp/episodes/dt2208310218523330016523250/) | No export | Only unrelated images and thumbnails were detected. No usable chapter group. |
| [GlobalComix](https://globalcomix.com/c/test-49/chapters/en/1) | No export | The landing page showed a cover and a canvas, without a complete image group. |

## Method and limits

I ran the extension on live URLs in isolated Chromium profiles with permission pre-granted for each test origin and local page capture. I left the personal Chrome profile unchanged. I checked archive integrity, decoded each image, checked numbering and duplicate hashes, rendered every PDF page, and visually sampled exports. The test stopped early on verification screens and after about 17 seconds if no chapter group appeared. A slow or interactive viewer may behave differently.

Version 2.0.1 ignores episode identifiers longer than five digits when suggesting chapter numbers and filters small thumbnail groups more strictly. I retested Comic DAYS, MANGA Plus Creators and all three passing pages with these changes. The other results are from 2.0.0.
