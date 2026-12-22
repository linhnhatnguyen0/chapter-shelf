"use strict";
// One pipeline: source (website or files) -> chapters -> Kindle pages -> book.
// Sources: reader.js (+ generic.js) for reader sites, dao.js for Daomeoden,
// pdf.js for PDFs. Pages and books: files.js and output.js.
const $=id=>document.getElementById(id);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const report=text=>$("status").textContent=text;
function log(text){const a=$("log");a.textContent+=text+"\n";a.scrollTop=a.scrollHeight}
let readerId=null,controller=null,picker=null,previewDoc=null,previewSeq=0,widePages=[],thumbs=[];
// Images of chapters loaded during this visit, so starting again after a pause
// (or with other page settings) does not download them twice.
const cache=new Map();

const safe=s=>s.replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").slice(0,100).replace(/[. ]+$/,"")||"Book";
const nameOf=f=>f.name.replace(/\.[^.]+$/,"").trim()||"Comic";
function settings(){
  const format=$("format").value,coverMode=BOOKS.includes(format)?$("coverMode").value:"page";
  const cover=coverMode==="custom"?$("cover").files[0]:null;
  return {format,size:$("size").value,layout:$("layout").value,mode:$("wide").value,dir:$("direction").value,
    color:!$("gray").checked,trim:$("trim").checked,lang:$("lang").value,book:BOOKS.includes(format)?$("bookMode").value:"chapter",
    // Files on this computer have no series cover, so both other choices give page 1.
    coverMode,coverFile:cover,coverId:cover?"|cover:"+cover.name+":"+cover.size+":"+cover.lastModified:coverMode==="page"&&!fromFiles()?"|cover:page1":""};
}
const fromFiles=()=>$("srcFiles").checked;
function linkKind(){
  const v=$("link").value.trim();
  if(!v)return null;
  try{
    return chapterSource(v);
  }catch{return undefined}
}
function fileKind(){
  const list=[...$("local").files];
  if(!list.length)return null;
  if(list.every(f=>/\.pdf$/i.test(f.name)))return "pdf";
  if(list.length===1&&/\.zip$/i.test(list[0].name))return "zip";
  if(list.every(f=>/^image\/(jpeg|png|webp)$/.test(f.type)))return "images";
  return "mixed";
}
function selected(){return picker?picker.list.filter(c=>c.box.checked):[]}
const chapterNum=c=>c.n.replace(/^0+(?=\d)/,"");
// The title used for an "All chapters in one book" file when the field is empty.
function defaultTitle(){
  if(fromFiles()){
    const list=[...$("local").files];
    return list.length===1?nameOf(list[0]):list.length?nameOf(list[0])+" and "+(list.length-1)+" more":"Book";
  }
  const k=linkKind();
  if(picker){
    const s=selected();
    return picker.title+(s.length?" "+(s.length===1?"Chapter "+chapterNum(s[0]):"Chapters "+chapterNum(s[0])+"-"+chapterNum(s.at(-1))):"");
  }
  if(k){
    const series=k.slug.split("/").pop().replace(/^Series-/,""),a=$("first").value,b=$("last").value;
    return series+" "+(a===b?"Chapter "+a:"Chapters "+a+"-"+b);
  }
  return "Book";
}
const HINTS={keep:"Wide pages stay upright on a landscape page.",fit:"Wide pages shrink to fit a portrait page, with white space above and below.",
  cw:"Wide pages are turned 90° to the right.",ccw:"Wide pages are turned 90° to the left.",split:"Wide pages are cut in the middle into two pages."};

// Shows only what applies to the chosen source and format.
function refresh(){
  const files=fromFiles(),o=settings(),k=linkKind(),fk=fileKind();
  $("webSource").hidden=files;$("fileSource").hidden=!files;
  $("chapters").hidden=files;
  $("pickerBox").hidden=!k;$("rangeBox").hidden=!!picker||!!k?.requiresList;
  $("manual").hidden=!picker||!!k?.requiresList;
  $("advanced").hidden=k?.key!=="auto";
  $("access").textContent=k===undefined?"This is not a link Chapter Shelf can read. Paste an HTTPS chapter link."
    :k?.key==="dao"?"Daomeoden · daomeoden.net and its imggo.net image servers"
    :k?.key==="net"?"NetTruyenUS · nettruyenus.monster and api.khotruyen.site"
    :k?.key==="hi"?"Hinettruyen · Chrome page capture for the reader tab. Images stay local."
    :k?.series&&k.requiresList?new URL(k.series).hostname+" · Load Chapter List"
    :k?"Any reader · "+new URL($("link").value.trim()).hostname+" · Load a list or follow next links from this chapter."
    :"Site access is requested when you load a list or start.";
  $("fileHint").textContent=fk==="mixed"?"Choose PDFs only, one Chapter Shelf ZIP, or images only."
    :fk==="pdf"&&!PAGED.includes(o.format)?"PDFs can be saved as a Kindle EPUB, a Kindle AZW3 or a Kindle image ZIP."
    :"Each PDF is one chapter. Images are ordered by filename with numbers in order, so 2 comes before 10.";
  const pages=PAGED.includes(o.format),none=o.format==="zip";
  $("size").disabled=$("layout").disabled=$("gray").disabled=none;
  $("wide").disabled=$("direction").disabled=$("trim").disabled=!pages;
  $("lang").disabled=$("coverMode").disabled=$("cover").disabled=$("bookMode").disabled=!BOOKS.includes(o.format);
  $("coverBox").hidden=o.coverMode!=="custom";
  $("coverHint").textContent=!BOOKS.includes(o.format)?"The cover applies to AZW3 and EPUB."
    :o.coverMode==="custom"?(o.coverFile?"This image is the cover of every book. The pages stay the same.":"Choose a JPEG, PNG or WebP image to continue.")
    :o.coverMode==="page"?"Each book uses its own first page."
    :files?"Files on this computer have no series cover, so page 1 is used."
    :"Read from the series page on the site. If none is found, page 1 is used.";
  const titled=o.book==="one"||files&&$("local").files.length===1&&pages;
  $("title").disabled=!titled;
  $("title").placeholder=titled?defaultTitle():"Series - Chapter 0001, one per chapter";
  $("hint").textContent=pages?HINTS[o.mode]+(o.mode==="split"?" The "+(o.dir==="rtl"?"right":"left")+" half comes first.":""):"Landscape and direction apply to EPUB, AZW3 and Kindle image ZIP.";
  $("previewBox").hidden=!(files&&fk==="pdf"&&previewDoc);
  $("start").textContent={epub:o.book==="one"?"Make One EPUB":"Make EPUB",azw3:o.book==="one"?"Make One AZW3":"Make AZW3",kindle:"Make Kindle ZIP",pdf:"Save PDF",both:"Save PDF and ZIP",zip:"Save Images"}[o.format];
  const ready=files?!!fk&&fk!=="mixed"&&!(fk==="pdf"&&!pages):picker||k?.requiresList?selected().length>0:!!k;
  $("start").disabled=!!controller||!ready||o.coverMode==="custom"&&!o.coverFile;
  $("pickerHint").textContent=picker?selected().length+" of "+picker.list.length+" chapters selected":"Checks the reader and series in a background tab.";
}
// A new link: fill the chapter numbers and forget an old chapter list.
function linkChanged(){
  picker=null;$("books").replaceChildren();
  if(!controller)report("Ready");
  const k=linkKind();
  if(k&&!k.requiresList)$("first").value=$("last").value=k.chapter;
  refresh();
}
function useHash(){
  const text=decodeURIComponent(location.hash.slice(1));
  history.replaceState(null,"",location.pathname);
  if(controller||!/^https:\/\//.test(text))return;
  $("srcWeb").checked=true;$("link").value=text;linkChanged();
}

// Shared chapter list with ranges, select all and clear.
function drawPicker(){
  const card=document.createElement("article"),title=document.createElement("h3");
  const bar=document.createElement("div"),grid=document.createElement("div"),input=document.createElement("input");
  const [apply,all,none]=["Apply","Select All","Clear"].map(t=>{const b=document.createElement("button");b.type="button";b.textContent=t;return b});
  bar.className="bar";grid.className="grid";input.placeholder="1-5, 8, 129.1";input.setAttribute("aria-label","Chapter ranges");
  bar.append(input,apply,all,none);card.append(title,bar,grid);
  title.textContent=picker.title+" · "+picker.list.length+" chapters";
  const set=fn=>{for(const c of picker.list)c.box.checked=fn(c);refresh()};
  all.onclick=()=>set(()=>true);none.onclick=()=>set(()=>false);
  apply.onclick=()=>{try{const rs=chapterRanges(input.value);set(c=>rs.some(([a,b])=>+c.n>=a&&+c.n<=b))}catch(e){report(e.message)}};
  input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();apply.click()}};
  for(const c of picker.list){
    const row=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.checked=picker.direct.has(c.url);box.onchange=refresh;c.box=box;
    row.title=c.url;row.append(box,c.n+(c.dup?" · "+c.id:""));grid.append(row);
  }
  $("books").replaceChildren(card);
}

// The thumbnails of the latest chapter, as a check that pages look right.
function showPages(pages){
  for(const u of thumbs)URL.revokeObjectURL(u);
  thumbs=pages.slice(0,6).map(p=>URL.createObjectURL(p.blob));
  $("latest").replaceChildren(...thumbs.map((u,i)=>{const im=new Image();im.src=u;im.alt="Page "+(i+1);return im}));
  $("latestBox").hidden=false;
}

// Receives chapters in order and writes one book per chapter, or gathers them
// into one EPUB or AZW3 with a contents entry per chapter.
function collector(o,skip,signal){
  const one=o.book==="one",book={pages:[],toc:[],bytes:0};
  let saved=0,skipped=0,failed=0;
  return {
    get counts(){return {saved,skipped,failed}},
    fail(){failed++},
    // null: already saved. An array: images loaded earlier. true: fetch it.
    async need(key){
      if(!one&&skip&&!(await pendingJobs(key,o,true)).length){skipped++;return null}
      return cache.get(key)||true;
    },
    async add({files,pages,base,title,key,label}){
      const rep=s=>report(label+" · "+s),lg=s=>log(label+" · "+s);
      if(files)cache.set(key,files);
      if(one){
        pages??=await chapterPages(files,o,signal,rep);
        book.toc.push({title:label,index:book.pages.length});book.pages.push(...pages);
        book.bytes+=pages.reduce((n,p)=>n+p.blob.size,0);
        if(book.bytes>200000000)throw Error("The book is above 200 MB. Choose fewer chapters or a smaller Kindle screen.");
        lg(pages.length+" pages added to the book");showPages(pages);saved++;return;
      }
      const jobs=await pendingJobs(key,o,skip);
      if(!jobs.length){skipped++;lg("Already saved");return}
      if(pages){for(const j of jobs)await writePages(pages,j.kind,base,title,j.key,o,signal,rep,lg)}
      else pages=await writeOutputs(files,jobs,base,title,o,signal,rep,lg);
      if(pages)showPages(pages);
      saved++;
    },
    async finish(title,id){
      if(!one)return;
      if(!book.pages.length)throw Error("No pages to put in the book.");
      const key=(o.format==="azw3"?"bookazw33|":"book4|")+id+"|"+pageKey(o)+"|"+o.lang+"|"+title+o.coverId;
      if(skip&&await alreadySaved(key)){log("This book is already saved");return}
      await writePages(book.pages,o.format,"Chapter Shelf/Books/"+safe(title),title,key,o,signal,report,log,book.toc);
    },
    summary(){
      return one?"Done · One "+o.format.toUpperCase()+", "+book.toc.length+" chapters, "+book.pages.length+" pages"
        :"Done · "+saved+" saved, "+skipped+" skipped"+(failed?", "+failed+" failed":"");
    }
  };
}

async function fromWebsite(o,skip,signal,col){
  const k=linkKind(),title=$("title").value.trim()||defaultTitle();
  if(picker){
    try{
      const chosen=selected();
      $("progress").max=chosen.length;
      for(const [j,c] of chosen.entries()){
        signal.throwIfAborted();
        const name="Chapter "+chapterLabel(c),label=k.slug+" · "+c.n+(c.dup?" ("+c.id+")":"");
        try{
          const {base,key}=await k.output(c,name);
          const want=await col.need(key);
          if(want===null){log(label+" · Already saved");continue}
          report((j+1)+"/"+chosen.length+" · "+label);
          const files=Array.isArray(want)?want:await k.images(c,signal);
          await col.add({files,base,title:k.slug.split("/").pop()+" - "+name,key,label:o.book==="one"?"Chapter "+c.n:label});
        }catch(e){
          signal.throwIfAborted();
          if(o.book==="one")throw Error("Chapter "+c.n+" failed: "+e.message+". No book saved. Start again to reuse loaded chapters.");
          col.fail();log("Failed · "+label+" · "+e.message);
        }finally{$("progress").value=j+1}
      }
      await col.finish(title,k.bookKey(chosen));
    }finally{await closeReader()}
    return;
  }
  const a=Number($("first").value),b=Number($("last").value);
  await fetchRange(k,a,b,signal,id=>col.need(id),
    ch=>col.add({files:ch.files,base:ch.base,title:ch.title,key:ch.id,label:ch.name}));
  await col.finish(title,k.slug+"|"+a+"-"+b);
}
async function fromFilesOnDisk(o,signal,col){
  const list=[...$("local").files],kind=fileKind(),one=list.length===1;
  const title=$("title").value.trim();
  $("progress").max=list.length;
  if(kind==="pdf"){
    for(const [i,file] of list.entries()){
      signal.throwIfAborted();
      const name=one&&o.book!=="one"&&title||nameOf(file);
      let doc;
      try{
        doc=i===0&&previewDoc?previewDoc:await openPdf(file);
        const pages=await pdfPages(doc,o,signal,s=>report((i+1)+"/"+list.length+" · "+name+" · "+s));
        await col.add({pages,base:"Chapter Shelf/EPUB/"+safe(name),title:name,key:"pdf|"+file.name+"|"+file.size,label:name});
      }finally{if(doc&&doc!==previewDoc)await doc.loadingTask.destroy()}
      $("progress").value=i+1;
    }
  }else{
    const files=kind==="zip"?await readArchive(list[0],signal):await readImages(list,signal,report);
    const name=(one?title&&o.book!=="one"?title:nameOf(list[0]):"Local images");
    const clean=name.replace(/[^\p{L}\p{N} _-]/gu,"_").slice(0,100)||"Chapter";
    await col.add({files,base:"Chapter Shelf/Rebuilt/"+clean,title:name,key:"rebuilt|"+clean+"|"+files.length,label:name});
    $("progress").value=list.length;
  }
  await col.finish(title||defaultTitle(),"files|"+list.map(f=>f.name+":"+f.size).join(","));
}

async function start(){
  if(controller)return;
  const o=settings(),skip=$("skip").checked,files=fromFiles(),k=files?null:linkKind();
  controller=new AbortController();const signal=controller.signal;
  busy(true);$("progress").value=0;$("log").textContent="";
  try{
    if(!files){
      // The permission request must be the first await so Chrome still sees the click.
      const allowed=await chrome.permissions.request(k.access);
      if(!allowed)throw Error("Site access declined. Nothing was downloaded.");
      signal.throwIfAborted();
    }
    o.cover=coverFinder({file:o.coverFile,source:o.coverMode==="series"?k:null,link:$("link").value.trim(),series:picker?.series,gray:!o.color},signal);
    const col=collector(o,skip,signal);
    if(files)await fromFilesOnDisk(o,signal,col);
    else await navigator.locks.request("chapter-shelf",{ifAvailable:true},async lock=>{
      if(!lock)throw Error("Another Chapter Shelf download is running.");
      await fromWebsite(o,skip,signal,col);
    });
    report(col.summary());
  }catch(e){
    report(signal.aborted?"Stopped":"Paused · "+e.message);
    if(!signal.aborted&&!files)log("Start again to resume. Saved files are skipped and loaded chapters are reused.");
    const tab=await chrome.tabs.getCurrent();await chrome.tabs.update(tab.id,{active:true});
  }finally{controller=null;busy(false)}
}
function busy(on){
  $("settings").disabled=on;$("stop").disabled=!on;$("start").disabled=on;
  if(!on)refresh();
}
$("scan").onclick=async()=>{
  if(controller)return;
  controller=new AbortController();const signal=controller.signal;
  busy(true);$("log").textContent="";
  try{
    const k=linkKind();
    if(!await chrome.permissions.request({origins:k.access.origins}))throw Error("Site access declined. Nothing was opened.");
    report("Reading the chapter list");
    const result=await k.list(signal);
    signal.throwIfAborted();
    if(!result.list.length){
      report(picker?"No new list found. Your selection is unchanged.":"No list found. Use First and Last chapter.");
      return;
    }
    picker=result;
    drawPicker();
    report(picker.list.length?"Found "+picker.list.length+" chapters. Tick the ones you want.":"No chapters found.");
  }catch(e){report(signal.aborted?"Stopped":e.message)}
  finally{controller=null;busy(false)}
};
$("start").onclick=start;
$("stop").onclick=()=>{controller?.abort();report("Stopping…")};
$("reader").onclick=async()=>{if(readerId)await chrome.tabs.update(readerId,{active:true})};

// PDF preview: the first chosen PDF, with the current page settings.
async function preview(){
  const id=++previewSeq;
  if(!previewDoc||controller)return;
  const n=Number($("page").value);
  if(!Number.isInteger(n)||n<1||n>previewDoc.numPages)return;
  try{
    const {images,wide,rotation}=await pdfRender(previewDoc,n,settings());
    if(id!==previewSeq)return;
    $("stage").replaceChildren(...images);
    $("caption").textContent="Page "+n+" of "+previewDoc.numPages+" · "+(wide?"Landscape":"Portrait")+(rotation?", PDF rotation "+rotation+"°":"")+" → "+images.map(c=>c.width+" × "+c.height).join(" + ");
  }catch(e){if(id===previewSeq)$("caption").textContent="Preview failed: "+e.message}
}
$("local").onchange=async()=>{
  const old=previewDoc;previewDoc=null;widePages=[];++previewSeq;
  if(old)await old.loadingTask.destroy();
  refresh();
  const list=[...$("local").files];
  if(fileKind()!=="pdf")return;
  try{
    const doc=await openPdf(list[0]);
    if($("local").files[0]!==list[0]){await doc.loadingTask.destroy();return}
    previewDoc=doc;
    for(let i=1;i<=doc.numPages;i++){const v=(await doc.getPage(i)).getViewport({scale:1});if(v.width>v.height)widePages.push(i)}
    $("page").max=doc.numPages;$("page").value=widePages[0]||1;$("widePage").disabled=!widePages.length;
    report(list.length+" PDF"+(list.length>1?"s":"")+" · "+list[0].name+": "+doc.numPages+" pages, "+widePages.length+" landscape");
    refresh();await preview();
  }catch(e){report("Cannot read "+list[0].name+": "+e.message)}
};
$("widePage").onclick=()=>{$("page").value=widePages.find(n=>n>Number($("page").value))||widePages[0];preview()};
$("page").onchange=preview;
for(const id of ["size","wide","direction","gray","trim"])$(id).addEventListener("change",preview);
$("manual").onclick=()=>{linkChanged();report("Use First and Last chapter.")};
$("link").addEventListener("input",linkChanged);
$("settings").addEventListener("change",refresh);
$("first").addEventListener("input",refresh);$("last").addEventListener("input",refresh);
addEventListener("hashchange",useHash);
useHash();refresh();
