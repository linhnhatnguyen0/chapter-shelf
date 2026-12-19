// The toolbar button opens Chapter Shelf with the current page's link filled in.
// An already open Chapter Shelf tab is focused and given the new link instead of
// opening a second one (it keeps its settings, and ignores the link while busy).
async function openShelf(tab) {
  const url = /^https:\/\//.test(tab.url||"") ? tab.url.split("#")[0] : "";
  const page = chrome.runtime.getURL("index.html");
  const hash = url ? "#" + encodeURIComponent(url) : "";
  const [existing] = await chrome.tabs.query({url: page + "*"});
  if (existing) {
    await chrome.tabs.update(existing.id, url ? {active:true, url:page+hash} : {active:true});
    await chrome.windows.update(existing.windowId, {focused:true});
    return;
  }
  await chrome.tabs.create({url: page + hash});
}
chrome.action.onClicked.addListener(openShelf);
