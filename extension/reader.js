"use strict";
// Chapter sources that follow a reader site: Hinettruyen, NetTruyenUS and any
// other HTTPS reader (generic.js). Page helpers ($, wait, report, log) and the
// readerId tab come from main.js.

const sites = {
  auto:{image:()=>true},
  hi: {
    origins:["https://hinettruyen.com/*","https://www.hinettruyen.com/*"],
    image:u=>/^(?:[a-z0-9-]+\.)*kcgsbok\.com$|^(www\.)?hinettruyen\.com$/.test(u.hostname)
  },
  net: {
    origins:["https://nettruyenus.monster/*","https://api.khotruyen.site/*"],
    image:u=>u.hostname==="api.khotruyen.site" && /^\/api\/assets\/\d+\/content$/.test(u.pathname)
  }
};
function parse(input){
  const u=new URL(input.trim());
  if(u.username||u.password||u.port||u.protocol!=="https:")throw Error("Paste a secure reader URL.");
  if(/^(www\.)?hinettruyen\.com$/.test(u.hostname)){
    const m=u.pathname.match(/^\/truyen-tranh\/([a-z0-9-]+)(?:\/chuong-(\d+(?:\.\d+)?))?\/?$/);
    if(m)return {key:"hi",slug:m[1],chapter:Number(m[2]??1),prefix:"https://hinettruyen.com/truyen-tranh/"+m[1]+"/chuong-"};
  }
  if(u.hostname==="nettruyenus.monster"){
    const m=u.pathname.match(/^\/([a-z0-9-]+)\/([a-z0-9-]+-\d+)-chap-(\d+)\/?$/);
    if(m)return {key:"net",slug:"NetTruyenUS/"+m[2],chapter:Number(m[3]),prefix:u.origin+"/"+m[1]+"/"+m[2]+"-chap-"};
  }
  return genericSite(u);
}
// Runs in Chrome's isolated extension world. Only collect numbered reader images.
function inspectReader(key,path,chapter){
  if(location.pathname.replace(/\/$/,"")!==path)
    return {wrong:true};
  const images=Array.from(document.querySelectorAll(key==="net"?".reading-detail .page-chapter img":'img[alt*="ảnh số"]'));
  if(!images.length)return {total:0};
  const result=[];
  for(const [i,img] of images.entries()){
    const m=img.alt.match(/chương\s+(\d+(?:\.\d+)?)\s+ảnh số\s+(\d+)\b/i);
    if(key==="hi" && (!m || Number(m[1])!==chapter || Number(m[2])!==i+1))return {mismatch:i+1};
    if(key==="net" && img.currentSrc && img.complete && img.naturalWidth &&
        !img.currentSrc.startsWith("https://api.khotruyen.site/api/assets/") && !img.dataset.src)
      return {badImage:i+1};
    if((key==="net" && !img.currentSrc.startsWith("https://api.khotruyen.site/api/assets/")) || !img.complete || img.naturalWidth<100 || !img.currentSrc.startsWith("https://")){
      img.scrollIntoView({block:"center",behavior:"instant"});
      break;
    }
    result.push({url:img.currentSrc,width:img.naturalWidth,height:img.naturalHeight});
  }
  return {total:images.length,items:result};
}
async function loadReader({key,prefix},chapter,signal){
  const url=prefix+chapter;
  if(readerId) await chrome.tabs.update(readerId,{url,active:true});
  else readerId=(await chrome.tabs.create({url,active:true})).id;
  $("reader").hidden=false;
  let start=Date.now(),lastCount=-1,lastChange=start,notice=false;
  while(true){
    signal.throwIfAborted();
    await wait(450);
    const tab=await chrome.tabs.get(readerId);
    let state;
    if(tab.url?.split(/[?#]/)[0].replace(/\/$/,"")===url && !tab.pendingUrl){
      try{
        const [result]=await chrome.scripting.executeScript({
          target:{tabId:readerId},func:inspectReader,args:[key,new URL(url).pathname,chapter]
        });
        state=result.result;
      }catch(e){if(tab.status==="complete" && Date.now()-start>10000) throw e}
    }
    if(state?.badImage)throw Error("Unsupported or missing image at "+state.badImage);
    if(state?.mismatch)throw Error("Unexpected image numbering at "+state.mismatch);
    if(!state?.total){
      if(Date.now()-start>7000 && !notice){
        report("Waiting for the reader. Complete any verification in the reader tab.");
        log("Check the reader tab for verification or a missing chapter.");notice=true;
      }
      if(Date.now()-start>180000)throw Error("No reader images after 3 minutes. Check the chapter URL and site access.");
      continue;
    }
    const count=state.items.length;
    report("Chapter "+chapter+" · Loaded "+count+" of "+state.total+" images");
    if(count===state.total){
      if(new Set(state.items.map(x=>x.url)).size!==count)throw Error("Duplicate image URL. Check for placeholders.");
      return state.items;
    }
    if(count!==lastCount){lastCount=count;lastChange=Date.now()}
    if(Date.now()-lastChange>45000)throw Error("Image "+(count+1)+" did not load. Check the reader tab.");
  }
}
function validateImageHost(item,key){
  const u=new URL(item.url);
  if(u.protocol!=="https:" || u.port || u.username || u.password || !sites[key].image(u))
    throw Error("Unsupported image host: "+u.hostname+". No request was sent.");
  return u;
}
// Up to three tries with a growing pause. A refused host or a 4xx other than 408/429 is not retried.
async function getImage(item,signal,key){
  const u=validateImageHost(item,key);
  for(let attempt=1;;attempt++){
    signal.throwIfAborted();
    let res,fatal=false;
    try{
      res=await fetch(u,{signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),credentials:"omit",redirect:"error"});
      if(!res.ok){
        fatal=res.status<500 && res.status!==408 && res.status!==429;
        throw Error("Image host returned HTTP "+res.status+". Check access before retrying.");
      }
      return await verifyImage(await res.blob(),item);
    }catch(e){
      signal.throwIfAborted();
      if(fatal||attempt===3)throw e;
      log("Image retry "+attempt+" · "+e.message);
      await wait(1000*attempt);
    }
  }
}
async function verifyImage(blob,item){
  const ext={"image/jpeg":"jpg","image/webp":"webp","image/png":"png"}[blob.type];
  if(!ext)throw Error("Expected JPEG, PNG or WebP. Received "+blob.type);
  const bm=await createImageBitmap(blob);
  try{
    if(item.width!==bm.width || item.height!==bm.height)throw Error("Image size differs from the reader.");
  }finally{bm.close()}
  return {blob,ext,width:item.width,height:item.height};
}

// The images in a saved page (MHTML): address -> function that decodes it.
function mhtmlImages(text){
  const header=text.slice(0,4096).split(/\r?\n\r?\n/)[0];
  const boundary=header.match(/\bboundary="?([^"\s;]+)/i)?.[1];
  if(!boundary)throw Error("Chrome did not return a readable page archive.");
  const images=new Map();
  for(const part of text.split("--"+boundary)){
    const cut=part.search(/\r?\n\r?\n/);
    if(cut<0)continue;
    const headers=part.slice(0,cut).replace(/\r?\n[ \t]+/g,"");
    const location=headers.match(/^Content-Location:[ \t]*(.+)$/im)?.[1].trim();
    const type=headers.match(/^Content-Type:[ \t]*([^;\s]+)/im)?.[1].toLowerCase();
    if(!location||images.has(location)||!/^Content-Transfer-Encoding:\s*base64\s*$/im.test(headers)||!type?.startsWith("image/"))continue;
    images.set(location,()=>{
      const bytes=atob(part.slice(cut)),data=new Uint8Array(bytes.length);
      for(let j=0;j<data.length;j++)data[j]=bytes.charCodeAt(j);
      return new Blob([data],{type});
    });
  }
  return images;
}
// Chrome archives the current page locally. Keep only the exact numbered
// reader resources, in DOM order. Never render archive HTML or save the tab.
async function captureChapter(items,url,signal,key="hi"){
  const tabId=readerId;
  async function checkTab(){
    signal.throwIfAborted();
    const tab=await chrome.tabs.get(tabId);
    if(tab.pendingUrl || !tab.url || normalized(tab.url)!==normalized(url))
      throw Error("The reader tab changed. Reopen this chapter and run it again.");
  }
  const wanted=new Map(items.map((item,i)=>[validateImageHost(item,key).href,i]));
  await checkTab();
  report("Saving the loaded chapter locally…");
  const archiveBlob=await chrome.pageCapture.saveAsMHTML({tabId});
  await checkTab();
  if(!archiveBlob)throw Error("Chrome could not save the reader tab. Check that the chapter is visible.");
  const saved=mhtmlImages(await archiveBlob.text());
  const files=new Array(items.length);
  let count=0;
  for(const [location,i] of wanted){
    signal.throwIfAborted();
    const image=saved.get(location);
    if(!image)continue;
    files[i]=await verifyImage(image(),items[i]);
    report("Checking loaded images · "+(++count)+" of "+items.length);
  }
  if(count!==items.length){
    const missing=files.findIndex(f=>!f)+1;
    throw Error("Chrome saved "+count+" of "+items.length+" images. Check image "+missing+" in the reader or try its other image server. No incomplete files saved.");
  }
  return files;
}
async function readerKey(base,address){
  const signature=await crypto.subtle.digest("SHA-256",encode(address+"|"+$("pagesSelector").value));
  return base+"|"+Array.from(new Uint8Array(signature),v=>v.toString(16).padStart(2,"0")).join("");
}
async function closeReader(){
  if(readerId)await chrome.tabs.remove(readerId).catch(()=>{});
  readerId=null;$("reader").hidden=true;
}
async function readerFiles(site,n,sourceURL,state,signal,dashboard,name){
  const key=site.key;
  const items=state?.items || await loadReader(site,n,signal);
  await chrome.tabs.update(dashboard,{active:true});
  const files=key!=="net"?await captureChapter(items,sourceURL||site.prefix+n,signal,key):[];
  // Keep requests bounded and append in reader order, even on slow connections.
  if(key==="net")for(let i=0;i<items.length;i+=2){
    signal.throwIfAborted();
    report(name+" · Reading image "+(i+1)+" of "+items.length);
    files.push(...await Promise.all(items.slice(i,i+2).map(item=>getImage(item,signal,key))));
  }
  return files;
}
// Walks chapters a to b. need(id) decides each chapter: null skips it (already
// saved), an array reuses those images, anything else fetches them. take({files,
// name,base,id,n,title}) receives every chapter that is not skipped, in order.
async function fetchRange(site,a,b,signal,need,take){
  const {slug,key}=site;
  if(b<a)throw Error("Last chapter must be at least the first chapter.");
  const dashboard=(await chrome.tabs.getCurrent()).id;
  $("progress").max=b-a+1;
  const seen=new Set();
  let current=site.url;
  if(key==="auto" && site.numbered && a<site.chapter)throw Error("Paste the first chapter of your range or an earlier one.");
  try{
    for(let n=key==="auto" && site.numbered ? site.chapter : a;n<=b;n++){
      signal.throwIfAborted();
      const name="Chapter "+(key==="hi"?chapterLabel({n:String(n)}):numbered(n)),base="Chapter Shelf/"+slug+"/"+name;
      let id=base;
      if(key==="auto"){
        if(!current)throw Error("No reliable link to chapter "+n+". Paste that chapter URL or specify a next-link selector.");
        const address=normalized(current);
        if(seen.has(address))throw Error("Reader navigation loop. Stopped.");
        seen.add(address);
        id=await readerKey(base,address);
      }
      const want=n<a?null:await need(id,n);
      const fetch=want!==null && !Array.isArray(want);
      const sourceURL=current;
      let state;
      if(key==="auto" && (n<b || fetch)){
        report("Finding chapter "+n);
        state=await genericReader(current,n,signal,!fetch);
        if(n<b)current=nextURL(state,n,current,seen);
        if(n<a)continue;
      }
      if(want===null){log(name+" · Already saved");$("progress").value=n-a+1;continue}
      let files=want;
      if(fetch){
        report("Opening "+name);
        files=await readerFiles(site,n,sourceURL,state,signal,dashboard,name);
      }
      await take({files,name,base,id,n,title:slug.split("/").pop()+" - "+name});
      $("progress").value=n-a+1;
      if(fetch && n<b)await wait(3000);
    }
  }finally{
    await closeReader();
  }
}
// Accept only the flat, sequential, uncompressed archives written by archive().
async function readArchive(file,signal){
  const invalid=()=>{throw Error("Choose an intact Chapter Shelf image ZIP.")};
  if(file.size<22||file.size>2**31)invalid();
  const view=async (start,end)=>new DataView(await file.slice(start,end).arrayBuffer());
  const end=await view(file.size-22,file.size);
  if(end.getUint32(0,true)!==0x06054b50)invalid();
  const count=end.getUint16(10,true),limit=end.getUint32(16,true);
  if(!count||limit>=file.size)invalid();
  const files=[];
  let at=0;
  for(let i=1;i<=count;i++){
    signal.throwIfAborted();
    report("Checking image "+i+" of "+count);
    const head=await view(at,at+30);
    if(head.byteLength!==30||head.getUint32(0,true)!==0x04034b50||head.getUint32(6,true)!==0)invalid();
    const length=head.getUint32(18,true),nameSize=head.getUint16(26,true);
    const name=await file.slice(at+30,at+30+nameSize).text();
    if(!/^\d+\.(jpg|webp|png)$/.test(name)||parseInt(name,10)!==i)invalid();
    at+=30+nameSize+head.getUint16(28,true);
    if(!length||at+length>limit||length>64000000)invalid();
    const blob=file.slice(at,at+length);
    let crc=-1;
    for(const b of new Uint8Array(await blob.arrayBuffer()))crc=(crc>>>8)^crcTable[(crc^b)&255];
    if((~crc>>>0)!==head.getUint32(14,true))invalid();
    const bm=await createImageBitmap(blob);
    files.push({blob,ext:name.split(".")[1],width:bm.width,height:bm.height});
    bm.close();
    at+=length;
  }
  if(at!==limit)invalid();
  return files;
}
