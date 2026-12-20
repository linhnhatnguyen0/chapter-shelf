// Copies the Chapter Shelf extension pages into ui/. The extension stays the
// source of truth; Chrome-only files (manifest.json, open.js, _locales) are left out.
// A few sentences that send the user to Chrome are reworded for the app's Edge
// window. Each must be found exactly, so a new extension version cannot drift silently.
const fs = require("fs"), path = require("path");
// Default source: ../extension in the repository, or the ChapterShelf311 folder next to this app.
const src = path.resolve(process.argv[2] || [path.join(__dirname, "..", "..", "extension"), path.join(__dirname, "..", "..", "ChapterShelf311", "extension")]
  .find(dir => fs.existsSync(path.join(dir, "index.html"))) || "extension folder not found");
const dst = path.join(__dirname, "..", "ui");
if (!fs.existsSync(path.join(src, "index.html"))) throw Error("No extension found at " + src);
const WORDING = [
  ["chapters.js", "Open the series in Chrome, check verification and retry Load Chapter List.",
    "Click Browser, open the series tab in the Edge window, check verification and retry Load Chapter List."]
];
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true, filter: f => !["manifest.json", "open.js", "_locales"].includes(path.basename(f)) });
for (const [file, from, to] of WORDING) {
  const p = path.join(dst, file), text = fs.readFileSync(p, "utf8");
  if (text.split(from).length !== 2) throw Error("Wording to adapt not found once in " + file + ": " + from);
  fs.writeFileSync(p, text.replace(from, to));
}
const version = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8")).version;
console.log("Copied Chapter Shelf " + version, src, "->", dst);
