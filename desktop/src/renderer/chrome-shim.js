"use strict";
// The parts of the Chrome extension API that Chapter Shelf uses, backed by the
// desktop app (src/main.js). Loaded before every extension page's own scripts.
(() => {
  const native = window.shelfNative;
  if (!native) return;
  const call = native.call;
  const chrome = globalThis.chrome || {};
  chrome.runtime = { id: "chapter-shelf-desktop", getURL: p => new URL(p, location.origin + "/").href };
  chrome.storage = { local: { get: keys => call("storage.get", keys ?? null), set: items => call("storage.set", items) } };
  // The app has no per-site permission prompt: the pages still check every host themselves.
  chrome.permissions = { request: async () => true, contains: async () => true };
  chrome.downloads = {
    async download({ url, filename }) {
      const bytes = await (await fetch(url)).arrayBuffer();
      return call("downloads.save", filename, bytes);
    },
    search: query => call("downloads.search", query || {}),
    cancel: async () => {}
  };
  chrome.tabs = {
    create: opts => call("tabs.create", opts || {}),
    update: (id, opts) => call("tabs.update", id, opts || {}),
    get: id => call("tabs.get", id),
    remove: id => call("tabs.remove", id),
    getCurrent: () => call("tabs.getCurrent"),
    query: async () => []
  };
  chrome.scripting = {
    executeScript: ({ target, func, args = [] }) =>
      call("scripting.execute", target.tabId, "(" + func.toString() + ")(..." + JSON.stringify(args) + ")")
  };
  chrome.pageCapture = {
    saveAsMHTML: async ({ tabId }) => new Blob([await call("pageCapture.mhtml", tabId)], { type: "multipart/related" })
  };
  globalThis.chrome = chrome;
})();
