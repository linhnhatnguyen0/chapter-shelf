"use strict";
// Bridge for the extension pages. Only the `shelfNative.call` door is exposed;
// main.js checks every method name against its own list.
const { contextBridge, ipcRenderer } = require("electron");
async function call(method, ...args) {
  const r = await ipcRenderer.invoke("shelf", method, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
contextBridge.exposeInMainWorld("shelfNative", { call });

// Two header items replace the extension's toolbar button:
//   Browser        opens the app's Edge window (or brings it forward).
//   Use Edge Page  puts the page shown in Edge into the link box. Chapter Shelf
//                  recognises Daomeoden and the other readers itself; settings stay.
let edgeOpen = false;
ipcRenderer.on("edge-state", (_e, open) => {
  edgeOpen = open;
  document.getElementById("browserToggle")?.setAttribute("aria-pressed", String(open));
});
function say(text) {
  const status = document.getElementById("status");
  if (status) status.textContent = text;
}
addEventListener("DOMContentLoaded", () => {
  const inner = document.querySelector(".nav__inner");
  if (!inner) return;
  let nav = inner.querySelector(".nav__links");
  if (!nav) { nav = document.createElement("nav"); nav.className = "nav__links"; nav.setAttribute("aria-label", "App"); inner.append(nav); }
  const style = document.createElement("style");
  style.textContent = '.nav__link[aria-pressed="true"]{color:var(--gray-1000);background:var(--gray-alpha-200)}';
  document.head.append(style);
  const item = (id, text, title, run) => {
    const link = document.createElement("a");
    link.className = "nav__link"; link.href = "#"; link.id = id; link.textContent = text; link.title = title;
    link.addEventListener("click", async e => {
      e.preventDefault();
      try { await run(); } catch (err) { say(err.message); }
    });
    nav.append(link);
    return link;
  };
  item("browserToggle", "Browser", "Open the Chapter Shelf Edge window", () => call("edge.show"))
    .setAttribute("aria-pressed", String(edgeOpen));
  item("useEdge", "Use Edge Page", "Put the page shown in Edge into the link box", async () => {
    if (document.getElementById("settings")?.disabled) throw Error("A run is in progress. Stop it or wait for it to finish.");
    const url = String(await call("edge.currentPage")).split("#")[0];
    if (!/^https:\/\//.test(url)) throw Error("Open a chapter or series page in Edge first.");
    location.hash = "#" + encodeURIComponent(url);
  });
  // Language switch. i18n-vi.js has already set <html lang> from the saved choice.
  const vi = document.documentElement.lang === "vi";
  const langLink = item("langToggle", vi ? "English" : "Tiếng Việt", vi ? "Switch to English" : "Chuyển sang tiếng Việt", () => {
    if (document.getElementById("settings")?.disabled) throw Error("A run is in progress. Stop it or wait for it to finish.");
    localStorage.setItem("shelf.lang", vi ? "en" : "vi");
    location.reload();
  });
  langLink.lang = vi ? "en" : "vi";
  langLink.dataset.noTranslate = "";
  // Desktop wording: reader pages open in the app's Edge window, not a Chrome tab.
  const reader = document.getElementById("reader");
  if (reader) reader.textContent = "Show Reader";
  const where = document.getElementById("where");
  if (where) where.textContent = "Reader pages open in the Chapter Shelf Edge window. If a site asks for verification, complete it there. Files go to Downloads / Chapter Shelf.";
});
