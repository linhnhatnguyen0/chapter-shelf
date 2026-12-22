"use strict";
// Vietnamese interface for the Chapter Shelf pages (extension and desktop app).
// The pages are written in English. This script translates what they show: page
// text, button labels, hints, status and log lines, and the placeholder/title/
// aria-label/alt attributes. It only changes what is displayed; file names and
// EPUB contents are unchanged.
//
// Language: localStorage "shelf.lang" ("vi" by default, or "en"); the header switch
// sets it. The desktop app sets window.SHELF_DESKTOP (its Edge wording) and, for
// tests, window.SHELF_LANG_FORCE.
(() => {
  const lang = window.SHELF_LANG_FORCE || localStorage.getItem("shelf.lang") || "vi";
  const desktop = window.SHELF_DESKTOP === true;
  document.documentElement.lang = lang;

  // Header switch between Tiếng Việt and English. It reloads the page, so not during a run.
  addEventListener("DOMContentLoaded", () => {
    const inner = document.querySelector(".nav__inner");
    if (!inner) return;
    let nav = inner.querySelector(".nav__links");
    if (!nav) { nav = document.createElement("nav"); nav.className = "nav__links"; nav.setAttribute("aria-label", "App"); inner.append(nav); }
    const vi = lang === "vi", link = document.createElement("a");
    link.className = "nav__link"; link.href = "#"; link.id = "langToggle"; link.lang = vi ? "en" : "vi";
    link.textContent = vi ? "English" : "Tiếng Việt";
    link.title = vi ? "Switch to English" : "Chuyển sang tiếng Việt";
    link.dataset.noTranslate = "";
    link.addEventListener("click", e => {
      e.preventDefault();
      if (document.getElementById("settings")?.disabled) {
        const status = document.getElementById("status");
        if (status) status.textContent = "A run is in progress. Stop it or wait for it to finish.";
        return;
      }
      localStorage.setItem("shelf.lang", vi ? "en" : "vi");
      location.reload();
    });
    nav.append(link);
  });
  if (lang !== "vi") return;

  const EXACT = new Map(Object.entries({
    // Header (index.html and preload-app.js)
    "Make a Kindle book": "Tạo sách Kindle",
    "Paste a chapter link or choose files, set up the pages and the book, then start. Everything is processed on this computer.":
      "Dán link chương hoặc chọn file, thiết lập trang và sách, rồi bắt đầu. Mọi thứ được xử lý ngay trên máy này.",
    "Browser": "Trình duyệt",
    "Open the Chapter Shelf Edge window": "Mở cửa sổ Edge của Chapter Shelf",
    "Use Edge Page": "Dùng trang Edge",
    "Put the page shown in Edge into the link box": "Đưa trang đang mở trong Edge vào ô link",
    "App": "Ứng dụng",
    // Source
    "Source": "Nguồn",
    "Website": "Trang web",
    "Files on this computer": "File trên máy này",
    "Chapter or series URL": "Link chương hoặc bộ truyện",
    "Access is requested for the reader site when you start.": "Quyền truy cập trang đọc được yêu cầu khi bạn bắt đầu.",
    "Site access is requested when you load a list or start.": "Quyền truy cập trang được yêu cầu khi bạn tải danh sách hoặc bắt đầu.",
    "This is not a link Chapter Shelf can read. Paste an HTTPS chapter link.": "Chapter Shelf không đọc được link này. Hãy dán link chương HTTPS.",
    "Daomeoden · daomeoden.net and its imggo.net image servers": "Daomeoden · daomeoden.net và máy chủ ảnh imggo.net",
    "NetTruyenUS · nettruyenus.monster and api.khotruyen.site": "NetTruyenUS · nettruyenus.monster và api.khotruyen.site",
    "Hinettruyen · Chrome page capture for the reader tab. Images stay local.": desktop
      ? "Hinettruyen · Lưu trang từ tab đọc trong Edge. Ảnh chỉ nằm trên máy này."
      : "Hinettruyen · Chrome lưu lại trang của tab đọc. Ảnh chỉ nằm trên máy này.",
    "Any reader": "Trang đọc bất kỳ",
    "Load a list or follow next links from this chapter.": "Tải danh sách, hoặc đi theo link chương sau từ chương này.",
    "PDFs, one Chapter Shelf ZIP, or images": "PDF, một file ZIP của Chapter Shelf, hoặc ảnh",
    "Each PDF is one chapter. Images are ordered by filename with numbers in order, so 2 comes before 10.":
      "Mỗi PDF là một chương. Ảnh được xếp theo tên file, số theo thứ tự, nên 2 đứng trước 10.",
    "Choose PDFs only, one Chapter Shelf ZIP, or images only.": "Chỉ chọn PDF, một file ZIP của Chapter Shelf, hoặc chỉ ảnh.",
    "PDFs can be saved as a Kindle EPUB, a Kindle AZW3 or a Kindle image ZIP.": "PDF chỉ lưu được thành Kindle EPUB, Kindle AZW3 hoặc ZIP ảnh Kindle.",
    // Chapters
    "Chapters": "Chương",
    "First chapter": "Chương đầu",
    "Last chapter": "Chương cuối",
    "Load Chapter List": "Tải danh sách chương",
    "Use First and Last": "Dùng chương đầu và cuối",
    "Reads the series page in a background tab.": "Đọc trang bộ truyện trong một tab nền.",
    "Checks the reader and series in a background tab.": "Kiểm tra trang đọc và bộ truyện trong một tab nền.",
    "Reader detection": "Nhận diện trang đọc",
    "Leave blank for automatic detection. For an unusual layout, enter CSS selectors for the page images and the next chapter link.":
      "Để trống để tự nhận diện. Với bố cục lạ, nhập CSS selector cho ảnh trang và link chương sau.",
    "Page images": "Ảnh trang",
    "Next link": "Link chương sau",
    "Apply": "Áp dụng",
    "Select All": "Chọn tất cả",
    "Clear": "Bỏ chọn",
    "Chapter ranges": "Khoảng chương",
    // Pages
    "Pages": "Trang",
    "Kindle screen": "Màn hình Kindle",
    "Long strips": "Truyện cuộn dài",
    "Keep panels together": "Giữ nguyên khung truyện",
    "Larger text, more breaks": "Chữ to hơn, ngắt nhiều hơn",
    "One image per page": "Mỗi ảnh một trang",
    "Landscape pages": "Trang ngang",
    "Keep landscape upright": "Giữ trang ngang",
    "Fit on a portrait page": "Thu vừa trang dọc",
    "Rotate clockwise": "Xoay theo chiều kim đồng hồ",
    "Rotate counterclockwise": "Xoay ngược chiều kim đồng hồ",
    "Split into two pages": "Tách thành hai trang",
    "Reading direction": "Hướng đọc",
    "Left to right": "Trái sang phải",
    "Right to left (manga)": "Phải sang trái (manga)",
    "Convert to grayscale": "Chuyển sang ảnh xám",
    "Detect wide artwork inside white margins (PDF pages)": "Nhận diện tranh ngang nằm trong lề trắng (trang PDF)",
    "No preview": "Chưa có xem trước",
    "Preview PDF page": "Xem trước trang PDF",
    "Next Wide Page": "Trang ngang tiếp theo",
    "Wide pages stay upright on a landscape page.": "Trang rộng giữ nguyên trên một trang ngang.",
    "Wide pages shrink to fit a portrait page, with white space above and below.": "Trang rộng được thu nhỏ vừa trang dọc, có khoảng trắng ở trên và dưới.",
    "Wide pages are turned 90° to the right.": "Trang rộng được xoay 90° sang phải.",
    "Wide pages are turned 90° to the left.": "Trang rộng được xoay 90° sang trái.",
    "Wide pages are cut in the middle into two pages. The left half comes first.": "Trang rộng được cắt đôi ở giữa thành hai trang. Nửa trái đứng trước.",
    "Wide pages are cut in the middle into two pages. The right half comes first.": "Trang rộng được cắt đôi ở giữa thành hai trang. Nửa phải đứng trước.",
    "Landscape and direction apply to EPUB, AZW3 and Kindle image ZIP.": "Trang ngang và hướng đọc chỉ áp dụng cho EPUB, AZW3 và ZIP ảnh Kindle.",
    "Landscape": "Ngang",
    "Portrait": "Dọc",
    // Book
    "Book": "Sách",
    "Save as": "Lưu thành",
    "Kindle image ZIP": "ZIP ảnh Kindle",
    "PDF + image ZIP": "PDF + ZIP ảnh",
    "Original images (ZIP)": "Ảnh gốc (ZIP)",
    "One book per chapter": "Mỗi chương một cuốn",
    "All chapters in one book": "Gộp tất cả vào một cuốn",
    "Book title": "Tên sách",
    "Cover": "Bìa sách",
    "Use series cover": "Dùng ảnh bìa bộ truyện",
    "Use page 1 as cover": "Dùng trang 1 làm bìa",
    "Use a custom image": "Dùng ảnh riêng từ máy này",
    "Cover image": "Ảnh bìa",
    "The cover applies to AZW3 and EPUB.": "Bìa sách chỉ áp dụng cho AZW3 và EPUB.",
    "This image is the cover of every book. The pages stay the same.": "Ảnh này là bìa của mọi cuốn. Các trang truyện giữ nguyên.",
    "Choose a JPEG, PNG or WebP image to continue.": "Hãy chọn một ảnh JPEG, PNG hoặc WebP để tiếp tục.",
    "Each book uses its own first page.": "Mỗi cuốn dùng trang đầu tiên của chính nó.",
    "Files on this computer have no series cover, so page 1 is used.": "File trên máy này không có ảnh bìa bộ truyện nên sẽ dùng trang 1.",
    "Read from the series page on the site. If none is found, page 1 is used.": "Lấy từ trang bộ truyện trên web. Nếu không tìm thấy, trang 1 sẽ được dùng.",
    "Looking for the series cover": "Đang tìm ảnh bìa bộ truyện",
    "Series cover added": "Đã thêm ảnh bìa bộ truyện",
    "No series cover found. Page 1 is the cover.": "Không tìm thấy ảnh bìa bộ truyện. Dùng trang 1 làm bìa.",
    "The cover image could not be read. Choose a JPEG, PNG or WebP.": "Không đọc được ảnh bìa. Hãy chọn ảnh JPEG, PNG hoặc WebP.",
    "Series - Chapter 0001, one per chapter": "Bộ truyện - Chapter 0001, mỗi chương một cuốn",
    "Language": "Ngôn ngữ",
    "Vietnamese": "Tiếng Việt",
    "English": "Tiếng Anh",
    "Japanese": "Tiếng Nhật",
    "Korean": "Tiếng Hàn",
    "Chinese": "Tiếng Trung",
    "French": "Tiếng Pháp",
    "Other / unspecified": "Khác / không rõ",
    "Skip anything already saved with these settings": "Bỏ qua những gì đã lưu với cùng thiết lập",
    // Run panel
    "Make EPUB": "Tạo EPUB",
    "Make One EPUB": "Tạo một EPUB",
    "Make AZW3": "Tạo AZW3",
    "Make One AZW3": "Tạo một AZW3",
    "Make Kindle ZIP": "Tạo ZIP Kindle",
    "Save PDF": "Lưu PDF",
    "Save PDF and ZIP": "Lưu PDF và ZIP",
    "Save Images": "Lưu ảnh",
    "Stop": "Dừng",
    "Ready": "Sẵn sàng",
    "Local images": "Ảnh trên máy",
    "Show Reader": "Hiện trang đọc",
    "Show Reader Tab": "Hiện tab đọc",
    "Latest chapter": "Chương mới nhất",
    "Reader pages open in the Chapter Shelf Edge window. If a site asks for verification, complete it there. Files go to Downloads / Chapter Shelf.":
      "Trang đọc mở trong cửa sổ Edge của Chapter Shelf. Nếu trang web yêu cầu xác minh, hãy hoàn tất ở đó. File được lưu vào Downloads / Chapter Shelf.",
    "Keep this tab open. If a site asks for verification, complete it in the reader tab. Files go to Downloads / Chapter Shelf.":
      "Giữ tab này mở. Nếu trang web yêu cầu xác minh, hãy hoàn tất trong tab đọc. File được lưu vào Downloads / Chapter Shelf.",
    // Status and log
    "Done": "Xong",
    "Stopped": "Đã dừng",
    "Stopping…": "Đang dừng…",
    "Paused": "Tạm dừng",
    "Failed": "Lỗi",
    "Already saved": "Đã lưu từ trước",
    "This book is already saved": "Cuốn sách này đã được lưu từ trước",
    "Reading the chapter list": "Đang đọc danh sách chương",
    "Check the series tab for verification.": "Kiểm tra thẻ truyện để xác minh.",
    "No chapters found.": "Không tìm thấy chương nào.",
    "No new list found. Your selection is unchanged.": "Không tìm thấy danh sách mới. Lựa chọn của bạn giữ nguyên.",
    "No list found. Use First and Last chapter.": "Không tìm thấy danh sách. Hãy dùng chương đầu và cuối.",
    "Use First and Last chapter.": "Dùng chương đầu và cuối.",
    "Loading the full Hinettruyen list…": "Đang tải toàn bộ danh sách Hinettruyen…",
    "Waiting for Hinettruyen. Check the series tab for verification.": "Đang chờ Hinettruyen. Hãy kiểm tra bước xác minh trong tab bộ truyện.",
    "Hinettruyen did not finish loading. Click Browser, open the series tab in the Edge window, check verification and retry Load Chapter List.":
      "Hinettruyen chưa tải xong. Bấm Trình duyệt, mở tab bộ truyện trong cửa sổ Edge, kiểm tra bước xác minh rồi bấm lại Tải danh sách chương.",
    "Hinettruyen did not finish loading. Open the series in Chrome, check verification and retry Load Chapter List.":
      "Hinettruyen chưa tải xong. Mở bộ truyện trong Chrome, kiểm tra bước xác minh rồi bấm lại Tải danh sách chương.",
    "Could not read the chapter page.": "Không đọc được trang chương.",
    "Start again to resume. Saved files are skipped and loaded chapters are reused.": "Bấm bắt đầu lại để tiếp tục. File đã lưu sẽ được bỏ qua và chương đã tải được dùng lại.",
    "Site access declined. Nothing was downloaded.": "Quyền truy cập trang bị từ chối. Không có gì được tải.",
    "Site access declined. Nothing was opened.": "Quyền truy cập trang bị từ chối. Không có gì được mở.",
    "Another Chapter Shelf download is running.": "Một lượt tải khác của Chapter Shelf đang chạy.",
    "The book is above 200 MB. Choose fewer chapters or a smaller Kindle screen.": "Sách vượt quá 200 MB. Hãy chọn ít chương hơn hoặc màn hình Kindle nhỏ hơn.",
    "No pages to put in the book.": "Không có trang nào để đưa vào sách.",
    "No pages to save.": "Không có trang nào để lưu.",
    "Saving Kindle image ZIP": "Đang lưu ZIP ảnh Kindle",
    "Packaging EPUB": "Đang đóng gói EPUB",
    "Packaging AZW3": "Đang đóng gói AZW3",
    "EPUB exceeds 200 MB. Choose a smaller page size or fewer chapters.": "EPUB vượt quá 200 MB. Hãy chọn cỡ trang nhỏ hơn hoặc ít chương hơn.",
    "AZW3 exceeds 200 MB. Choose a smaller page size or fewer chapters.": "AZW3 vượt quá 200 MB. Hãy chọn cỡ trang nhỏ hơn hoặc ít chương hơn.",
    "Too many pages for one AZW3. Choose fewer chapters.": "Quá nhiều trang cho một file AZW3. Hãy chọn ít chương hơn.",
    "Saving originals": "Đang lưu ảnh gốc",
    "Saving PDF": "Đang lưu PDF",
    "PDF saved": "Đã lưu PDF",
    "Choose images first.": "Hãy chọn ảnh trước.",
    "Above 200 MB. Select a smaller page size or use a shorter PDF.": "Vượt quá 200 MB. Hãy chọn cỡ trang nhỏ hơn hoặc dùng PDF ngắn hơn.",
    "Chapter exceeds ZIP limits.": "Chương vượt giới hạn của ZIP.",
    "JPEG encoding failed.": "Mã hóa JPEG thất bại.",
    "Enter ranges such as 1-5, 8, 129.1": "Nhập khoảng chương, ví dụ 1-5, 8, 129.1",
    "Use an HTTPS daomeoden.net link": "Hãy dùng link daomeoden.net HTTPS",
    "Not a Daomeoden series or chapter link": "Không phải link bộ truyện hoặc chương Daomeoden",
    "The tab moved to another page. It was left open for you to check.": "Tab đã chuyển sang trang khác. Tab được giữ mở để bạn kiểm tra.",
    "If the site asks for verification, open the Daomeoden tab that was just created.": "Nếu trang web yêu cầu xác minh, hãy mở tab Daomeoden vừa được tạo.",
    "Could not read the chapter list or images. Check verification and site access.": "Không đọc được danh sách chương hoặc ảnh. Hãy kiểm tra bước xác minh và quyền truy cập trang.",
    "Series page not read": "Không đọc được trang bộ truyện",
    "Using the linked chapter only.": "Chỉ dùng chương trong link.",
    "Empty image": "Ảnh rỗng",
    "Image not loaded": "Ảnh chưa tải được",
    "Unsupported image host. No request was sent.": "Máy chủ ảnh không được hỗ trợ. Không có yêu cầu nào được gửi.",
    "No reader found. Check the URL, verification and image selector.": "Không tìm thấy trang đọc. Hãy kiểm tra link, bước xác minh và selector ảnh.",
    "Repeated image or placeholder. Check the image selector.": "Ảnh bị lặp hoặc là ảnh giữ chỗ. Hãy kiểm tra selector ảnh.",
    "Check the next-link CSS selector.": "Hãy kiểm tra CSS selector của link chương sau.",
    "Check the image CSS selector.": "Hãy kiểm tra CSS selector của ảnh.",
    "Reader page numbers are missing or out of order. Check the image selector.": "Số trang trên trang đọc bị thiếu hoặc sai thứ tự. Hãy kiểm tra selector ảnh.",
    "Chapter number on the page differs from the requested chapter.": "Số chương trên trang khác với chương được yêu cầu.",
    "Custom selector": "Selector tự chọn",
    "Numbered pages": "Trang có đánh số",
    "Reader image group": "Nhóm ảnh trên trang đọc",
    "Paste a secure reader URL.": "Hãy dán link trang đọc an toàn (HTTPS).",
    "Waiting for the reader. Complete any verification in the reader tab.": "Đang chờ trang đọc. Hãy hoàn tất bước xác minh (nếu có) trong tab đọc.",
    "Check the reader tab for verification or a missing chapter.": "Hãy kiểm tra tab đọc: có thể cần xác minh hoặc chương không tồn tại.",
    "No reader images after 3 minutes. Check the chapter URL and site access.": "Sau 3 phút vẫn không có ảnh. Hãy kiểm tra link chương và quyền truy cập trang.",
    "Duplicate image URL. Check for placeholders.": "Link ảnh bị trùng. Hãy kiểm tra ảnh giữ chỗ.",
    "Image size differs from the reader.": "Kích thước ảnh khác với trên trang đọc.",
    "The reader tab changed. Reopen this chapter and run it again.": "Tab đọc đã thay đổi. Hãy mở lại chương này và chạy lại.",
    "Saving the loaded chapter locally…": "Đang lưu chương đã tải vào máy…",
    "Checking loaded images": "Đang kiểm tra ảnh đã tải",
    "Chrome could not save the reader tab. Check that the chapter is visible.": "Không lưu được tab đọc. Hãy kiểm tra chương có đang hiển thị không.",
    "Chrome did not return a readable page archive.": "Không nhận được bản lưu trang đọc được.",
    "Last chapter must be at least the first chapter.": "Chương cuối phải lớn hơn hoặc bằng chương đầu.",
    "Paste the first chapter of your range or an earlier one.": "Hãy dán link chương đầu của khoảng hoặc một chương trước đó.",
    "Reader navigation loop. Stopped.": "Trang đọc chuyển vòng lặp. Đã dừng.",
    "Choose an intact Chapter Shelf image ZIP.": "Hãy chọn một file ZIP ảnh Chapter Shelf còn nguyên vẹn.",
    // Desktop app (main.js, edge.js, preload-app.js)
    "Microsoft Edge was not found. The reader needs Edge.": "Không tìm thấy Microsoft Edge. Trang đọc cần Edge.",
    "Edge did not start. If a Chapter Shelf Edge window is still open, close it and try again.": "Edge không khởi động được. Nếu cửa sổ Edge của Chapter Shelf vẫn đang mở, hãy đóng nó rồi thử lại.",
    "Edge is not running.": "Edge chưa chạy.",
    "Edge was closed.": "Edge đã bị đóng.",
    "Open Edge with Browser first.": "Hãy mở Edge bằng nút Trình duyệt trước.",
    "Open a chapter or series page in Edge first.": "Hãy mở một trang chương hoặc bộ truyện trong Edge trước.",
    "A run is in progress. Stop it or wait for it to finish.": "Đang có một lượt chạy. Hãy dừng nó hoặc chờ chạy xong.",
    "The reader page did not respond.": "Trang đọc không phản hồi.",
    "Invalid file name.": "Tên file không hợp lệ.",
    "Not allowed.": "Không được phép.",
    "Failed to fetch": "Không tải được (lỗi mạng)",
    "signal is aborted without reason": "Đã hủy",
    "This operation was aborted": "Đã hủy",
    "The user aborted a request.": "Đã hủy",
  }));

  // Whole-segment patterns. A function result is translated text; t() translates a captured part.
  const RULES = [
    [/^(\d+) saved, (\d+) skipped(?:, (\d+) failed)?$/, (m, s, k, f) => "đã lưu " + s + ", bỏ qua " + k + (f ? ", lỗi " + f : "")],
    [/^One (EPUB|AZW3), (\d+) chapters?, (\d+) pages?$/, (m, f, c, p) => "Một " + f + ", " + c + " chương, " + p + " trang"],
    [/^(\d+) of (\d+) chapters selected$/, (m, a, b) => "Đã chọn " + a + "/" + b + " chương"],
    [/^Found (\d+) chapters\. Tick the ones you want\.$/, (m, n) => "Tìm thấy " + n + " chương. Hãy đánh dấu các chương bạn muốn."],
    [/^(\d+) chapters?$/, (m, n) => n + " chương"],
    [/^Chapters? ([\d.]+(?: \([^)]+\))?)$/, (m, n) => "Chương " + n],
    [/^Chapters ([\d.]+)-([\d.]+)$/, (m, a, b) => "Chương " + a + "-" + b],
    [/^Chapter (\S+) failed: ([\s\S]*?)\.? No book saved\. Start again to reuse loaded chapters\.$/,
      (m, n, e) => "Chương " + n + " lỗi: " + t(e) + ". Không có sách nào được lưu. Bấm bắt đầu lại để dùng lại các chương đã tải."],
    [/^Image (\d+) of (\d+)$/, (m, a, b) => "Ảnh " + a + "/" + b],
    [/^Loaded (\d+) of (\d+) images$/, (m, a, b) => "Đã tải " + a + "/" + b + " ảnh"],
    [/^(\d+) of (\d+)$/, (m, a, b) => a + "/" + b],
    [/^Rendering page (\d+)(?: of (\d+))?$/, (m, a, b) => "Đang dựng trang " + a + (b ? "/" + b : "")],
    [/^Analyzing strip (\d+) of (\d+)$/, (m, a, b) => "Đang phân tích dải ảnh " + a + "/" + b],
    [/^Checking image (\d+) of (\d+)$/, (m, a, b) => "Đang kiểm tra ảnh " + a + "/" + b],
    [/^Reading image (\d+) of (\d+)$/, (m, a, b) => "Đang đọc ảnh " + a + "/" + b],
    [/^Waiting for chapter (\S+)\. Check verification or set an image selector\.$/, (m, n) => "Đang chờ chương " + n + ". Hãy kiểm tra bước xác minh hoặc đặt selector ảnh."],
    [/^Image (\d+) failed to load\. Check the reader or try a narrower selector\.$/, (m, n) => "Ảnh " + n + " không tải được. Hãy kiểm tra trang đọc hoặc thử selector hẹp hơn."],
    [/^Image (\d+) did not load\. Check the reader tab\.$/, (m, n) => "Ảnh " + n + " không tải được. Hãy kiểm tra tab đọc."],
    [/^Unsupported or missing image at (\d+)$/, (m, n) => "Ảnh " + n + " không được hỗ trợ hoặc bị thiếu"],
    [/^Unexpected image numbering at (\d+)$/, (m, n) => "Số thứ tự ảnh bất thường ở ảnh " + n],
    [/^Unsupported image host: (.+)\. No request was sent\.$/, (m, h) => "Máy chủ ảnh không được hỗ trợ: " + h + ". Không có yêu cầu nào được gửi."],
    [/^Image host returned HTTP (\d+)\. Check access before retrying\.$/, (m, n) => "Máy chủ ảnh trả về HTTP " + n + ". Hãy kiểm tra quyền truy cập trước khi thử lại."],
    [/^Image retry (\d+)$/, (m, n) => "Thử lại ảnh lần " + n],
    [/^Expected JPEG, PNG or WebP\. Received (.*)$/, (m, x) => "Cần ảnh JPEG, PNG hoặc WebP. Nhận được " + (x === "unknown" ? "loại không rõ" : x)],
    [/^Page (\d+)$/, (m, n) => "Trang " + n],
    [/^Page (\d+) of (\d+)$/, (m, a, b) => "Trang " + a + "/" + b],
    [/^(Landscape|Portrait)(?:, PDF rotation (\d+)°)? → (.*)$/,
      (m, o, r, s) => (o === "Landscape" ? "Ngang" : "Dọc") + (r ? ", PDF xoay " + r + "°" : "") + " → " + s],
    [/^Preview failed: ([\s\S]*)$/, (m, e) => "Xem trước lỗi: " + t(e)],
    [/^(\d+) PDFs?$/, (m, n) => n + " PDF"],
    [/^(.+): (\d+) pages, (\d+) landscape$/, (m, f, p, w) => f + ": " + p + " trang, " + w + " trang ngang"],
    [/^Cannot read (.+?): ([\s\S]*)$/, (m, f, e) => "Không đọc được " + f + ": " + t(e)],
    [/^(.+) is not JPEG, PNG or WebP\.$/, (m, f) => f + " không phải JPEG, PNG hoặc WebP."],
    [/^(.+) could not be decoded\.$/, (m, f) => "Không giải mã được " + f + "."],
    [/^(.+) is empty\.$/, (m, f) => f + " bị rỗng."],
    [/^Chrome saved (\d+) of (\d+) images\. Check image (\d+) in the reader or try its other image server\. No incomplete files saved\.$/,
      (m, a, b, c) => "Chỉ lưu được " + a + "/" + b + " ảnh. Hãy kiểm tra ảnh " + c + " trên trang đọc hoặc thử máy chủ ảnh khác. Không lưu file thiếu."],
    [/^No reliable link to chapter (\S+)\. Paste that chapter URL or specify a next-link selector\.$/,
      (m, n) => "Không tìm thấy link đáng tin cậy tới chương " + n + ". Hãy dán link chương đó hoặc đặt selector cho link chương sau."],
    [/^Finding chapter (\S+)$/, (m, n) => "Đang tìm chương " + n],
    [/^Opening (.+)$/, (m, x) => "Đang mở " + t(x)],
    [/^A range is reversed: (.+)$/, (m, x) => "Khoảng bị ngược: " + x],
    [/^Download interrupted: (.+)$/, (m, x) => "Tải xuống bị gián đoạn: " + x],
    [/^(\d+) pages? added to the book$/, (m, n) => "Đã thêm " + n + " trang vào sách"],
    [/^(\d+) pages?$/, (m, n) => n + " trang"],
    [/^(\d+) images saved$/, (m, n) => "Đã lưu " + n + " ảnh"],
    [/^(\d+) images?$/, (m, n) => n + " ảnh"],
    [/^Invalid file name: (.+)$/, (m, x) => "Tên file không hợp lệ: " + x],
    [/^No tab with id: (.+)\.$/, (m, x) => "Không có tab với id: " + x + "."],
    [/^Edge did not answer (.+)\.$/, (m, x) => "Edge không phản hồi " + x + "."],
  ];
  // Kept as they are: product, format and site names.
  const KEEP = new Set(["Chapter Shelf", "Kindle EPUB", "EPUB", "Kindle AZW3 (USB)", "AZW3", "PDF", "ZIP", "Daomeoden", "Hinettruyen", "NetTruyenUS",
    ".reader img", "a[rel=next]"]);            // CSS selector examples

  const made = new Set(), misses = new Set();
  window.__shelfMisses = misses;            // read by the tests: English text that has no translation
  window.__shelfT = s => t(s);              // used by the tests to check message strings
  function segment(s) {
    if (EXACT.has(s)) return EXACT.get(s);
    for (const [rx, fn] of RULES) { const m = s.match(rx); if (m) return fn(...m); }
    return null;
  }
  // Translates one line: whole line first, then each " · " part.
  function t(s) {
    const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], core = s.trim();
    if (!core || made.has(core) || KEEP.has(core)) return s;
    let out = segment(core);
    if (out == null && core.includes(" · ")) {
      const parts = core.split(" · ").map(p => segment(p) ?? (note(p), p));
      out = parts.join(" · ");
    } else if (out == null) note(core);
    if (out == null) return s;
    made.add(out);
    return lead + out + tail;
  }
  function note(s) {
    // Only English-looking text counts as missing: not URLs, numbers, file names or translated text.
    if (made.has(s) || KEEP.has(s) || !/[A-Za-z]{3}/.test(s) || /^https?:|^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return;
    misses.add(s);
  }
  const lines = s => s.split("\n").map(t).join("\n");
  const ATTRS = ["placeholder", "title", "aria-label", "alt"];
  function textNode(n) {
    if (n.parentElement && (/^(SCRIPT|STYLE|TITLE)$/.test(n.parentElement.tagName) || n.parentElement.closest("[data-no-translate]"))) return;
    const next = lines(n.data);
    if (next !== n.data) n.data = next;
  }
  function element(el) {
    if (el.closest("[data-no-translate]")) return;
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      // The book title placeholder shows the file name Chapter Shelf will use; leave it except the instruction.
      if (a === "placeholder" && el.id === "title" && el.getAttribute(a) !== "Series - Chapter 0001, one per chapter") continue;
      if (a === "title" && /^https?:/.test(el.getAttribute(a))) continue;
      const v = el.getAttribute(a), next = t(v);
      if (next !== v) el.setAttribute(a, next);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return textNode(root);
    if (root.nodeType !== 1) return;
    element(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = it.nextNode(); n; n = it.nextNode()) n.nodeType === 3 ? textNode(n) : element(n);
  }
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === "characterData") textNode(m.target);
      else if (m.type === "attributes") element(m.target);
      else for (const n of m.addedNodes) walk(n);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  addEventListener("DOMContentLoaded", () => walk(document.body));
})();
