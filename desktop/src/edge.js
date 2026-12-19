"use strict";
// Reader pages open in Microsoft Edge, not in Electron's built-in Chromium:
// Cloudflare's checks do not complete in the built-in one. Edge runs with its own
// profile inside the app's data folder (never the user's personal profile) and the
// app talks to it over the DevTools protocol: on a private pipe where Edge allows it,
// otherwise on a port on 127.0.0.1 that Edge picks and writes into that profile.
// Nothing about Edge is disguised; it is an ordinary Edge window.
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path");

function findEdge() {
  const env = process.env;
  return [env.CHAPTER_SHELF_EDGE,
    path.join(env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
    path.join(env.ProgramFiles || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Microsoft\\Edge\\Application\\msedge.exe")
  ].find(p => p && fs.existsSync(p));
}

class Edge {
  constructor({ profile, args = [], port = 0, onChange = () => {} }) {
    this.profile = profile; this.args = args; this.port = port; this.onChange = onChange;
    this.link = null; this.ready = null;
    this.calls = new Map(); this.nextCall = 1;
    this.targets = new Map();      // targetId -> { url, type, openerId, seen }
    this.tabs = new Map();         // app tab id -> tab state (only tabs the app opened)
    this.nextTab = 10;
  }
  get running() { return !!this.link; }

  start() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const exe = findEdge();
      if (!exe) throw Error("Microsoft Edge was not found. The reader needs Edge.");
      fs.mkdirSync(this.profile, { recursive: true });
      // An Edge left open by an earlier run of the app is used again.
      this.link = await this.connectPort(1500).catch(() => null) || await this.launchPipe(exe) || await this.launchPort(exe);
      await this.send("Browser.getVersion", {}, undefined, 10000);
      await this.send("Target.setDiscoverTargets", { discover: true });
      await this.send("Browser.setDownloadBehavior", { behavior: "deny" }).catch(() => {});
      this.onChange();
    })();
    this.ready.catch(() => { this.link?.close(); this.link = null; this.ready = null; });
    return this.ready;
  }
  edgeArgs(debug) {
    // Edge normally restarts itself once at launch ("compatibility layer" relaunch), which
    // drops the pipe; the switch below is the one Edge passes to itself on that restart.
    const extra = debug === "--remote-debugging-pipe" ? ["--edge-skip-compat-layer-relaunch",
      ...(this.port ? ["--remote-debugging-port=" + this.port] : [])] : [];
    return [`--user-data-dir=${this.profile}`, debug, ...extra, "--no-first-run", "--no-default-browser-check", "--hide-crash-restore-bubble",
      // Background reader tabs keep working at full speed, like the extension's tabs did.
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows", ...this.args, "about:blank"];
  }
  // Private pipe: no port at all (tests add a fixed one to look at the pages). If this
  // Edge build still hands the launch to another process, the pipe is lost: null.
  launchPipe(exe) {
    return new Promise(resolve => {
      const proc = spawn(exe, this.edgeArgs("--remote-debugging-pipe"), { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
      let buffer = "", link = null;
      const fail = () => { if (link) this.closed(link); else resolve(null); };
      proc.on("exit", fail); proc.on("error", fail);
      proc.stdio[3].on("error", () => {});
      proc.stdio[4].on("data", chunk => {
        buffer += chunk.toString("utf8");
        let end;
        while ((end = buffer.indexOf("\0")) >= 0) {
          const text = buffer.slice(0, end); buffer = buffer.slice(end + 1);
          try { this.receive(JSON.parse(text)); } catch {}
        }
      });
      link = { write: text => proc.stdio[3].write(text + "\0"), close: () => { try { proc.kill(); } catch {} } };
      // The pipe works if Edge answers; a launch that was handed off exits at once.
      this.link = link;
      this.send("Browser.getVersion", {}, undefined, 15000).then(() => resolve(link), () => { link = null; resolve(null); });
    });
  }
  // Port on 127.0.0.1 picked by Edge and written to <profile>/DevToolsActivePort.
  async launchPort(exe) {
    const file = path.join(this.profile, "DevToolsActivePort");
    fs.rmSync(file, { force: true });
    spawn(exe, this.edgeArgs("--remote-debugging-port=" + this.port), { stdio: "ignore", detached: true }).unref();
    return this.connectPort(20000).catch(() => {
      throw Error("Edge did not start. If a Chapter Shelf Edge window is still open, close it and try again.");
    });
  }
  async connectPort(ms) {
    const file = path.join(this.profile, "DevToolsActivePort"), end = Date.now() + ms;
    for (;;) {
      try {
        const [port, wsPath] = fs.readFileSync(file, "utf8").split(/\r?\n/);
        if (port && wsPath) return await new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
          const link = { write: text => ws.send(text), close: () => ws.close() };
          const timer = setTimeout(() => { ws.close(); reject(Error("timeout")); }, 3000);
          ws.onopen = () => { clearTimeout(timer); resolve(link); };
          ws.onerror = () => { clearTimeout(timer); reject(Error("no answer")); };
          ws.onclose = () => this.closed(link);
          ws.onmessage = e => { try { this.receive(JSON.parse(e.data)); } catch {} };
        });
      } catch {}
      if (Date.now() > end) throw Error("Edge is not running.");
      await new Promise(r => setTimeout(r, 250));
    }
  }
  closed(link) {
    if (this.link !== link) return;
    this.link = null; this.ready = null;
    for (const { reject } of this.calls.values()) reject(Error("Edge was closed."));
    this.calls.clear(); this.targets.clear(); this.tabs.clear();
    this.onChange();
  }
  async close() {
    const link = this.link;
    if (!link) return;
    await this.send("Browser.close", {}, undefined, 3000).catch(() => {});
    link.close(); this.closed(link);
  }

  send(method, params = {}, sessionId, ms = 30000) {
    if (!this.link) return Promise.reject(Error("Edge is not running."));
    const id = this.nextCall++;
    const message = JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.calls.delete(id); reject(Error("Edge did not answer " + method + ".")); }, ms);
      this.calls.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
      this.link.write(message);
    });
  }
  receive(msg) {
    if (msg.id) {
      const call = this.calls.get(msg.id);
      if (!call) return;
      this.calls.delete(msg.id);
      if (msg.error) call.reject(Error(msg.error.message)); else call.resolve(msg.result);
      return;
    }
    const p = msg.params || {};
    switch (msg.method) {
      case "Target.targetCreated": case "Target.targetInfoChanged": {
        const info = p.targetInfo;
        if (info.type !== "page") return;
        const known = this.targets.get(info.targetId);
        this.targets.set(info.targetId, { url: info.url, openerId: info.openerId, seen: known?.seen || Date.now(),
          changed: known && known.url !== info.url ? Date.now() : known?.changed || Date.now() });
        // Pop-ups that a reader tab opens (ads, new windows) are closed. Tabs the user
        // browses in keep Edge's own pop-up blocker.
        if (msg.method === "Target.targetCreated" && info.openerId &&
            [...this.tabs.values()].some(t => t.targetId === info.openerId))
          this.send("Target.closeTarget", { targetId: info.targetId }).catch(() => {});
        return;
      }
      case "Target.targetDestroyed": {
        this.targets.delete(p.targetId);
        for (const [id, t] of this.tabs) if (t.targetId === p.targetId) this.tabs.delete(id);
        return;
      }
    }
    const t = [...this.tabs.values()].find(x => x.session === msg.sessionId);
    if (!t) return;
    switch (msg.method) {
      case "Page.frameStartedLoading": if (p.frameId === t.targetId) t.loading = true; break;
      case "Page.frameStoppedLoading": if (p.frameId === t.targetId) { t.loading = false; t.pending = null; } break;
      case "Page.frameNavigated":
        if (!p.frame.parentId) { t.url = p.frame.url + (p.frame.urlFragment || ""); t.pending = null; t.world = null; }
        break;
      case "Page.navigatedWithinDocument": if (p.frameId === t.targetId) t.url = p.url; break;
      case "Page.javascriptDialogOpening":   // "Leave site?" and other dialogs never block a run
        this.send("Page.handleJavaScriptDialog", { accept: p.type === "beforeunload" }, t.session).catch(() => {});
        break;
    }
  }

  // ---------- Tabs opened by Chapter Shelf ----------
  tab(id) {
    const t = this.tabs.get(id);
    if (!t) throw Error("No tab with id: " + id + ".");
    return t;
  }
  info(id) {
    const t = this.tab(id);
    return { id, url: t.url, pendingUrl: t.pending || undefined, status: t.loading ? "loading" : "complete", active: false };
  }
  async create(url, active) {
    await this.start();
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", background: !active });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const id = this.nextTab++;
    const t = { targetId, session: sessionId, url: "about:blank", pending: null, loading: false, world: null };
    this.tabs.set(id, t);
    await this.send("Page.enable", {}, sessionId);
    if (url) await this.navigate(id, url);
    if (active) await this.activate(id);
    return id;
  }
  async navigate(id, url) {
    const t = this.tab(id);
    t.pending = url; t.loading = true;
    const r = await this.send("Page.navigate", { url }, t.session).catch(e => ({ errorText: e.message }));
    if (r.errorText && r.errorText !== "net::ERR_ABORTED") { t.loading = false; t.pending = null; }
  }
  async activate(id) {
    await this.send("Target.activateTarget", { targetId: this.tab(id).targetId });
  }
  async remove(id) {
    const t = this.tabs.get(id);
    if (!t) return;
    this.tabs.delete(id);
    await this.send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
  }
  // Runs code in an isolated world of the page, like chrome.scripting does.
  async execute(id, code) {
    const t = this.tab(id);
    for (let attempt = 0; ; attempt++) {
      if (!t.world) t.world = (await this.send("Page.createIsolatedWorld",
        { frameId: t.targetId, worldName: "Chapter Shelf" }, t.session)).executionContextId;
      try {
        const r = await this.send("Runtime.evaluate", { expression: code, contextId: t.world,
          awaitPromise: true, returnByValue: true }, t.session);
        if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      } catch (e) {
        if (attempt || !/context/i.test(e.message)) throw e;
        t.world = null;                 // the page navigated: make a new world and try once more
      }
    }
  }
  // Chromium's own MHTML writer, the same one behind chrome.pageCapture.
  async mhtml(id) {
    const { data } = await this.send("Page.captureSnapshot", { format: "mhtml" }, this.tab(id).session, 60000);
    return Buffer.from(data, "utf8");
  }

  // ---------- The page the user is looking at ----------
  // The visible tab in an Edge window; with several windows, the one changed last.
  async currentPage() {
    if (!this.link) throw Error("Open Edge with Browser first.");
    const pages = [...this.targets].filter(([, t]) => /^https?:\/\//.test(t.url)).sort((a, b) => b[1].changed - a[1].changed);
    for (const [targetId, t] of pages) {
      let sessionId;
      try {
        ({ sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true }, undefined, 5000));
        const { executionContextId } = await this.send("Page.createIsolatedWorld", { frameId: targetId, worldName: "Chapter Shelf check" }, sessionId, 5000);
        const r = await this.send("Runtime.evaluate", { expression: "document.visibilityState", contextId: executionContextId, returnByValue: true }, sessionId, 5000);
        if (r.result?.value === "visible") return t.url;
      } catch {} finally {
        if (sessionId) this.send("Target.detachFromTarget", { sessionId }).catch(() => {});
      }
    }
    if (pages.length) return pages[0][1].url;
    throw Error("Open a chapter or series page in Edge first.");
  }
  // Brings Edge forward, opening a window if none is left.
  async show() {
    await this.start();
    const pages = [...this.targets].sort((a, b) => b[1].changed - a[1].changed);
    const targetId = pages[0]?.[0] || (await this.send("Target.createTarget", { url: "about:blank" })).targetId;
    await this.send("Target.activateTarget", { targetId });
  }
}

module.exports = { Edge, findEdge };
