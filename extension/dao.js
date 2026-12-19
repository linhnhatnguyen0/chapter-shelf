"use strict";
// Daomeoden source: reads a series' chapter list and each chapter's images in a
// background tab. Ported from the Colorsoft fork's shelf.js. Uses wait() and log()
// from main.js.
const DAO_HOST="https://daomeoden.net", DAO_ORIGINS=[DAO_HOST+"/*","https://*.imggo.net/*"];

// Series link {url,slug} or chapter link {url,slug,n,id}. Throws for anything else.
function daoParse(link){
  const u=new URL(link),path=u.pathname.replace(/\/$/,"");
  if(u.origin!==DAO_HOST||u.username||u.password)throw Error("Use an HTTPS daomeoden.net link");
  const m=path.match(/^\/doc-truyen-tranh\/([a-z0-9-]+)\/chuong-(\d+(?:\.\d+)?)-(\d+)-(\d+)$/i);
  if(m)return {url:DAO_HOST+path,slug:m[1],n:m[2],id:m[3]+"-"+m[4]};
  const a=path.match(/^\/truyen-tranh\/([a-z0-9-]+)$/i);
  if(a)return {url:DAO_HOST+path,slug:a[1]};
  throw Error("Not a Daomeoden series or chapter link");
}
// Runs in the Daomeoden tab. Series page: chapter links. Chapter page: numbered images.
function daoInspect(path,chapter){
  if(location.pathname.replace(/\/$/,"")!==path)return;
  if(!chapter)return {title:document.querySelector("h1")?.innerText,links:Array.from(document.links,a=>a.href).filter(x=>x.startsWith(location.origin+"/doc-truyen-tranh/"))};
  const images=Array.from(document.images).filter(i=>/Trang\s+\d+\s*$/i.test(i.alt));
  return images.map(i=>({url:i.src.includes(".imggo.net/")?i.src:(i.dataset.src||i.src),num:Number(i.alt.match(/(\d+)\s*$/)[1])}));
}
function daoValid(link){
  try{const u=new URL(link);return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&u.hostname.endsWith(".imggo.net")&&u.pathname.startsWith("/books/")}catch{return false}
}
// Opens the page in a background tab and waits until two reads in a row agree.
async function daoScanTab(item,signal){
  const tab=await chrome.tabs.create({url:item.url,active:false});
  const path=new URL(item.url).pathname;
  let last="",own=true;
  try{
    for(let i=0;i<150;i++){
      signal.throwIfAborted();await wait(700);
      const t=await chrome.tabs.get(tab.id);
      if(t.url&&t.url.startsWith("http")&&new URL(t.url).pathname.replace(/\/$/,"")!==path){own=false;throw Error("The tab moved to another page. It was left open for you to check.")}
      if(i===12)log("If the site asks for verification, open the Daomeoden tab that was just created.");
      if(t.status!=="complete"&&i<6)continue;
      const data=await chrome.scripting.executeScript({target:{tabId:tab.id},func:daoInspect,args:[path,!!item.id]}).catch(()=>[]);
      const r=data[0]?.result;
      if(!r)continue;
      if(item.id){
        if(!r.length||r.some((x,j)=>x.num!==j+1||!daoValid(x.url)))continue;
      }else if(r.links.length<1)continue;
      const s=JSON.stringify(r);
      if(last===s&&i>=2)return r;
      last=s;
    }
    throw Error("Could not read the chapter list or images. Check verification and site access.");
  }finally{if(own)await chrome.tabs.remove(tab.id).catch(()=>{})}
}
// The series and its chapters, sorted by number. A chapter link whose series page
// cannot be read still yields that one chapter.
async function daoChapters(link,signal){
  const x=daoParse(link),items=new Map(),direct=new Set();
  if(x.id){items.set(x.url,x);direct.add(x.url)}
  let title=x.slug;
  try{
    const data=await daoScanTab({url:DAO_HOST+"/truyen-tranh/"+x.slug},signal);
    title=data.title?.trim()||x.slug;
    for(const href of data.links){
      try{const y=daoParse(href);if(y.slug===x.slug&&y.id)items.set(y.url,y)}catch{}
    }
  }catch(e){signal.throwIfAborted();if(!x.id)throw e;log("Series page not read · "+e.message+" · Using the linked chapter only.")}
  const list=[...items.values()].sort((a,b)=>a.n-b.n||a.id.localeCompare(b.id));
  for(const c of list)c.dup=list.filter(y=>y.n===c.n).length>1;
  return {title,slug:x.slug,list,direct};
}
async function daoDecode(blob){
  const ext={"image/jpeg":"jpg","image/webp":"webp","image/png":"png"}[blob.type];
  if(!ext)throw Error("Expected JPEG, PNG or WebP. Received "+(blob.type||"unknown"));
  const b=await createImageBitmap(blob);
  try{if(!b.width||!b.height)throw Error("Empty image");return {blob,ext,width:b.width,height:b.height}}finally{b.close()}
}
// Up to three tries per image with a growing pause.
async function daoGet(item,signal){
  for(let attempt=0;attempt<3;attempt++){
    signal.throwIfAborted();
    try{
      if(!daoValid(item.url))throw Error("Unsupported image host. No request was sent.");
      const r=await fetch(item.url,{credentials:"omit",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
      if(!r.ok)throw Error("HTTP "+r.status);
      const f=await daoDecode(await r.blob());
      if(f.width<100)throw Error("Image not loaded");
      return f;
    }catch(e){
      signal.throwIfAborted();
      if(attempt===2||!daoValid(item.url))throw Error("Page "+item.num+" · "+e.message);
      await wait(1000*(attempt+1));
    }
  }
}
// All images of one chapter, three at a time, in page order.
async function daoChapterImages(c,signal){
  const images=await daoScanTab(c,signal),files=[];
  for(let i=0;i<images.length;i+=3){
    report("Chapter "+c.n+" · Image "+(i+1)+" of "+images.length);
    files.push(...await Promise.all(images.slice(i,i+3).map(v=>daoGet(v,signal))));
  }
  return files;
}
