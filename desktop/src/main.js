"use strict";
// Chapter Shelf desktop (proof of concept).
// The extension pages in ui/ run unchanged. renderer/chrome-shim.js gives them a
// small `chrome` object; every call lands in the `api` table below.
//
// Reader pages (chapter pages, Daomeoden scans, the pages the user browses) open in
// Microsoft Edge with the app's own Edge profile; see edge.js.
const { app, BaseWindow, WebContentsView, ipcMain, protocol, session, shell, nativeTheme, Menu } = require("electron");
const { Edge } = require("./edge");
const fs = require("fs"), fsp = fs.promises, path = require("path");

if (process.env.CHAPTER_SHELF_PROFILE) app.setPath("userData", path.resolve(process.env.CHAPTER_SHELF_PROFILE));
const ROOT = path.join(__dirname, "..");
const UI = path.join(ROOT, "ui"), RENDERER = path.join(__dirname, "renderer");
const ORIGIN = "shelf://app/";
const APP_TAB = 1;

// Tests only: send every host to a local mock server.
if (process.env.CHAPTER_SHELF_TEST_HOST_RULES) app.commandLine.appendSwitch("host-resolver-rules", process.env.CHAPTER_SHELF_TEST_HOST_RULES);

protocol.registerSchemesAsPrivileged([{ scheme: "shelf",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// ---------- Local files: Downloads folder, storage, download records ----------
const downloadsRoot = () => path.resolve(process.env.CHAPTER_SHELF_DOWNLOADS || app.getPath("downloads"));
const dataFile = name => path.join(app.getPath("userData"), name);
function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(dataFile(name), "utf8")); } catch { return fallback; }
}
function writeJSON(name, value) {
  const file = dataFile(name), tmp = file + ".tmp";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
let storage, records;

// Same rules Chrome applies to a download filename: relative, no "..", no
// characters Windows refuses. Returns an absolute path inside the Downloads folder.
function downloadPath(filename) {
  if (typeof filename !== "string" || !filename || path.isAbsolute(filename)) throw Error("Invalid file name.");
  const parts = filename.split(/[\\/]+/).filter(Boolean).map(p =>
    p.replace(/[<>:"|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "").replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i, "_$1$2"));
  if (!parts.length || parts.some(p => !p || p === "." || p === "..")) throw Error("Invalid file name: " + filename);
  const root = downloadsRoot(), full = path.join(root, ...parts);
  if (!full.startsWith(root + path.sep)) throw Error("Invalid file name: " + filename);
  return full;
}
function uniquify(file) {
  if (!fs.existsSync(file)) return file;
  const { dir, name, ext } = path.parse(file);
  for (let i = 1; ; i++) {
    const next = path.join(dir, `${name} (${i})${ext}`);
    if (!fs.existsSync(next)) return next;
  }
}

// ---------- Window and the Edge reader ----------
let win, appView;
const APP_FOCUS = () => { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };

// Tests only: Edge gets the same host mapping and certificate rule as the app, and a
// fixed debugging port so the test can look at its pages.
const edgeArgs = [];
if (process.env.CHAPTER_SHELF_TEST_HOST_RULES) edgeArgs.push("--host-resolver-rules=" + process.env.CHAPTER_SHELF_TEST_HOST_RULES);
if (process.env.CHAPTER_SHELF_TEST_INSECURE === "1") edgeArgs.push("--ignore-certificate-errors");
let edge;
const sendEdgeState = () => { if (appView && !appView.webContents.isDestroyed()) appView.webContents.send("edge-state", edge.running); };

const withTimeout = (promise, ms, message) => Promise.race([promise,
  new Promise((_, reject) => setTimeout(() => reject(Error(message)), ms))]);

// ---------- The chrome.* calls made by the extension pages ----------
const api = {
  "storage.get"(keys) {
    if (keys == null) return { ...storage };
    const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    const out = {};
    for (const k of list) if (k in storage) out[k] = storage[k]; else if (keys && typeof keys === "object" && !Array.isArray(keys)) out[k] = keys[k];
    return out;
  },
  "storage.set"(items) { Object.assign(storage, items); writeJSON("storage.json", storage); },

  async "downloads.save"(filename, bytes) {
    const target = uniquify(downloadPath(filename));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const part = target + ".part";
    await fsp.writeFile(part, Buffer.from(bytes));
    await fsp.rename(part, target);
    const id = records.next++;
    records.items[id] = { filename: target, time: Date.now() };
    writeJSON("downloads.json", records);
    return id;
  },
  "downloads.search"(query = {}) {
    const ids = query.id != null ? [String(query.id)] : Object.keys(records.items);
    return ids.filter(id => records.items[id]).map(id => ({ id: Number(id), filename: records.items[id].filename,
      state: "complete", exists: fs.existsSync(records.items[id].filename) }));
  },

  // Reader tabs are Edge tabs. APP_TAB is this window.
  "tabs.getCurrent"() { return { id: APP_TAB, url: appView.webContents.getURL(), status: "complete", active: true }; },
  async "tabs.create"({ url, active = true } = {}) { return edge.info(await edge.create(url, active)); },
  "tabs.get"(id) {
    if (id === APP_TAB) return api["tabs.getCurrent"]();
    return edge.info(id);
  },
  async "tabs.update"(id, { url, active } = {}) {
    if (id === APP_TAB) { if (active) APP_FOCUS(); return api["tabs.getCurrent"](); }
    if (url) await edge.navigate(id, url);
    if (active) await edge.activate(id);
    return edge.info(id);
  },
  "tabs.remove"(id) { if (id !== APP_TAB) return edge.remove(id); },
  "scripting.execute"(id, code) {
    return withTimeout(edge.execute(id, code).then(result => [{ result }]), 8000, "The reader page did not respond.");
  },
  "pageCapture.mhtml"(id) { return edge.mhtml(id); },

  // Header items added by preload-app.js.
  "edge.show"() { return edge.show().then(() => true); },
  "edge.currentPage"() { return edge.currentPage(); }
};

async function answer(fn, args) {
  try { return { ok: true, value: await fn(...args) }; }
  catch (e) { return { ok: false, error: e?.message || String(e) }; }
}
ipcMain.handle("shelf", (e, method, ...args) => {
  if (e.sender !== appView.webContents || !Object.hasOwn(api, method)) return { ok: false, error: "Not allowed." };
  return answer(api[method], args);
});

// ---------- Sessions ----------
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".woff2": "font/woff2", ".bcmap": "application/octet-stream", ".pfb": "application/octet-stream",
  ".ttf": "font/ttf", ".icc": "application/vnd.iccprofile", ".wasm": "application/wasm", ".txt": "text/plain", ".svg": "image/svg+xml" };
async function serve(request) {
  const u = new URL(request.url);
  if (u.host !== "app") return new Response("Not found", { status: 404 });
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, "") || "index.html";
  const [base, sub] = rel.startsWith("desktop/") ? [RENDERER, rel.slice(8)] : [UI, rel];
  const file = path.resolve(base, sub);
  if (!file.startsWith(base + path.sep)) return new Response("Not found", { status: 404 });
  try {
    let body = await fsp.readFile(file);
    const ext = path.extname(file).toLowerCase();
    // Every extension page gets the chrome shim before its own scripts. The flags at
    // the top of <head> run before the extension's i18n-vi.js: SHELF_DESKTOP picks the
    // app wording, CHAPTER_SHELF_LANG=en|vi forces a language (tests).
    if (ext === ".html" && base === UI) {
      const force = /^(en|vi)$/.test(process.env.CHAPTER_SHELF_LANG || "") ? `window.SHELF_LANG_FORCE="${process.env.CHAPTER_SHELF_LANG}";` : "";
      body = body.toString("utf8")
        .replace("<head>", `<head><script>window.SHELF_DESKTOP=true;${force}</script>`)
        .replace("</head>", '<script src="desktop/chrome-shim.js"></script></head>');
    }
    return new Response(body, { headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "no-store" } });
  } catch { return new Response("Not found", { status: 404 }); }
}
function setupSessions() {
  const appSession = session.fromPartition("persist:shelf-app");
  appSession.protocol.handle("shelf", serve);
  // The extension could read image hosts thanks to host permissions. Here the app
  // pages get the same: image responses are readable by the app (cookies are never sent).
  appSession.webRequest.onHeadersReceived({ urls: ["https://*/*", "http://*/*"] }, (d, done) => {
    const headers = {};
    for (const [k, v] of Object.entries(d.responseHeaders || {}))
      if (!/^access-control-allow-(origin|credentials)$/i.test(k)) headers[k] = v;
    headers["Access-Control-Allow-Origin"] = ["*"];
    done({ responseHeaders: headers });
  });
  appSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));


  if (process.env.CHAPTER_SHELF_TEST_INSECURE === "1")       // tests only: self-signed mock sites
    appSession.setCertificateVerifyProc((_r, cb) => cb(0));
}

function createWindow() {
  nativeTheme.themeSource = "system";
  win = new BaseWindow({ width: 1180, height: 940, minWidth: 720, minHeight: 620, title: "Chapter Shelf",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#070707" : "#fafafa", show: false });
  appView = new WebContentsView({ webPreferences: { partition: "persist:shelf-app", preload: path.join(__dirname, "preload-app.js"),
    contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.contentView.addChildView(appView);
  const wc = appView.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  wc.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN)) e.preventDefault(); });
  wc.on("before-input-event", (_e, input) => {
    if (input.type === "keyDown" && input.control && input.shift && input.key.toLowerCase() === "i") wc.toggleDevTools();
  });
  const fit = () => { const { width, height } = win.getContentBounds(); appView.setBounds({ x: 0, y: 0, width, height }); };
  wc.on("page-title-updated", (_e, title) => win.setTitle(title));
  wc.on("dom-ready", sendEdgeState);              // each page learns whether Edge is open
  wc.loadURL(ORIGIN + "index.html");
  win.on("resize", fit);
  win.on("closed", () => app.quit());
  wc.once("did-finish-load", () => { fit(); win.show(); });
}

app.whenReady().then(() => {
  storage = readJSON("storage.json", {});
  records = readJSON("downloads.json", { next: 1, items: {} });
  edge = new Edge({ profile: path.join(app.getPath("userData"), "Edge reader"), args: edgeArgs,
    port: Number(process.env.CHAPTER_SHELF_TEST_EDGE_PORT) || 0, onChange: sendEdgeState });
  Menu.setApplicationMenu(null);
  setupSessions();
  createWindow();
});
// The Edge reader belongs to the app: it closes with it.
let quitting = false;
app.on("before-quit", e => {
  if (quitting || !edge?.running) return;
  e.preventDefault(); quitting = true;
  withTimeout(edge.close(), 4000, "").catch(() => {}).finally(() => app.quit());
});
app.on("window-all-closed", () => app.quit());
