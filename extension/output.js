"use strict";
// Saving and output formats. Needs files.js and azw3.js.
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function alreadySaved(key){
  const id=(await chrome.storage.local.get(key))[key];
  if(!Number.isInteger(id))return false;
  const [file]=await chrome.downloads.search({id});
  return file?.state==="complete" && file.exists;
}
async function save(blob,filename,key,signal){
  signal.throwIfAborted();
  const url=URL.createObjectURL(blob);
  try{
    const id=await chrome.downloads.download({url,filename,conflictAction:"uniquify",saveAs:false});
    while(true){
      const [file]=await chrome.downloads.search({id});
      if(!file || file.state==="interrupted")throw Error("Download interrupted: "+(file?.error||filename));
      if(file.state==="complete"){await chrome.storage.local.set({[key]:id});return}
      if(signal.aborted){await chrome.downloads.cancel(id);signal.throwIfAborted()}
      await pause(400);
    }
  }finally{URL.revokeObjectURL(url)}
}

// Settings (o) used everywhere:
//   format  epub | azw3 | kindle | pdf | both | zip      size  "1080x1440"
//   layout  panels | classic | original           mode  keep | fit | cw | ccw | split
//   dir     ltr | rtl      color  true unless grayscale      trim  PDF margin detection
//   coverId identifies a cover image chosen by the user      cover  finds the cover (cover.js)
//   lang    book language  book   chapter (one book per chapter) | one
const FORMATS={both:["pdf","zip"],pdf:["pdf"],zip:["zip"],kindle:["kindle"],epub:["epub"],azw3:["azw3"]};
// Formats made of Kindle pages, and those that can hold several chapters in one book.
const PAGED=["epub","azw3","kindle"],BOOKS=["epub","azw3"];
// The pdf and zip keys match 2.x, so Skip saved files still recognises those downloads.
const pageKey=o=>[o.layout,o.size,o.color,o.mode,o.dir].join("|");
function outputJobs(keyBase,o){
  return FORMATS[o.format].map(kind=>({kind,key:keyBase+{
    pdf:"|pdf12|"+o.layout+"|"+o.size+"|"+o.color,
    zip:"|zip",
    kindle:"|kindle4|"+pageKey(o),
    epub:"|epub4|"+pageKey(o)+"|"+o.lang+o.coverId,
    azw3:"|azw33|"+pageKey(o)+"|"+o.lang+o.coverId
  }[kind]}));
}
async function pendingJobs(keyBase,o,skip){
  const jobs=[];
  for(const job of outputJobs(keyBase,o))if(!(skip && await alreadySaved(job.key)))jobs.push(job);
  return jobs;
}
// Downloaded or local images ([{blob,ext,width,height}] in reading order) to Kindle pages.
function chapterPages(files,o,signal,report){
  return makePDF(files,o.size,o.color,"",signal,report,o.layout,"pages",{mode:o.mode,dir:o.dir});
}
// Kindle pages ([{blob,w,h}]) to a Kindle image ZIP, an EPUB or an AZW3.
async function writePages(pages,kind,base,title,key,o,signal,report,log,toc){
  if(kind==="kindle"){
    report("Saving Kindle image ZIP");
    const named=pages.map(p=>({...p,ext:"jpg",colorsoft:true}));
    await save(await archive(named,signal),base+"_Kindle.zip",key,signal);
    log("Kindle image ZIP · "+pages.length+" pages");
  }else{
    const type=kind.toUpperCase(),opt={lang:o.lang||"und",dir:o.dir||"ltr",size:o.size,toc,cover:await o.cover?.()};
    report("Packaging "+type);
    const book=await (kind==="azw3"?buildAzw3:buildBook)(pages,title,opt,signal);
    if(book.size>200000000)throw Error(type+" exceeds 200 MB. Choose a smaller page size or fewer chapters.");
    await save(book,base+"."+kind,key,signal);
    log(type+" · "+pages.length+" pages");
  }
}
// files: [{blob,ext,width,height}] in reading order. base: download path without extension.
// Returns the Kindle pages when any were made, for the preview.
async function writeOutputs(files,jobs,base,title,o,signal,report,log){
  let pages=null;
  for(const {kind,key} of jobs){
    signal.throwIfAborted();
    if(kind==="zip"){
      report("Saving originals");
      await save(await archive(files,signal),base+".zip",key,signal);
      log(files.length+" images saved");
    }else if(kind==="pdf"){
      const blob=await makePDF(files,o.size,o.color,title,signal,report,o.layout);
      report("Saving PDF");
      await save(blob,base+".pdf",key,signal);
      log("PDF saved");
    }else{
      pages??=await chapterPages(files,o,signal,report);
      await writePages(pages,kind,base,title,key,o,signal,report,log);
    }
  }
  return pages;
}
// Local images (not a ZIP): decode, then sort by filename with numbers in order.
async function readImages(list,signal,report){
  const sorted=[...list].sort((a,b)=>a.name.localeCompare(b.name,"en",{numeric:true,sensitivity:"base"}));
  const files=[];
  for(const [i,f] of sorted.entries()){
    signal.throwIfAborted();
    report("Checking image "+(i+1)+" of "+sorted.length);
    const ext={"image/jpeg":"jpg","image/webp":"webp","image/png":"png"}[f.type];
    if(!ext)throw Error(f.name+" is not JPEG, PNG or WebP.");
    let bm;
    try{bm=await createImageBitmap(f)}catch{throw Error(f.name+" could not be decoded.")}
    try{
      if(bm.width<1||bm.height<1)throw Error(f.name+" is empty.");
      files.push({blob:f,ext,width:bm.width,height:bm.height});
    }finally{bm.close()}
  }
  if(!files.length)throw Error("Choose images first.");
  return files;
}
