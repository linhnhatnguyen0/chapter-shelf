"use strict";
// The book cover: an image chosen by the user, else the series cover from the
// reader site, else nothing, and the book then uses its first page.
// Needs files.js, reader.js, dao.js and chapters.js.

// Runs in the series tab. Returns likely cover addresses, best first, or null
// while the page is still loading. An image counts only with real evidence:
// the page names it in its metadata, or its label repeats the series title.
function coverSnapshot(){
  if(document.readyState==="loading")return null;
  const plain=s=>(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const absolute=s=>{try{const u=new URL(s,document.baseURI);return u.protocol==="https:"?u.href:null}catch{return null}};
  const title=plain(document.querySelector("h1")?.innerText);
  const named=Array.from(document.querySelectorAll('meta[property="og:image"],meta[name="og:image"],meta[name="twitter:image"],link[rel="image_src"]'),
    m=>absolute(m.content||m.href)).filter(Boolean);
  const found=[];
  let waiting=false;
  for(const img of document.images){
    if(!img.getClientRects().length||img.closest("header,footer,nav,aside"))continue;
    const src=absolute(img.currentSrc||img.src);
    if(!src)continue;
    const label=plain(img.alt||img.title);
    let score=named.includes(src)?6:0;
    if(title.length>2&&label.includes(title))score+=4;
    if(score&&!img.complete){waiting=true;continue}
    const w=img.naturalWidth,h=img.naturalHeight;
    if(w<150||h<w*1.1||h>w*2)continue;
    if(img.closest('[class*="cover" i],[class*="thumb" i],[class*="poster" i],[class*="summary_image" i],[class*="col-image" i],[itemprop="image"]')||/cover|poster/i.test(img.className))score+=2;
    // A picture that links to another page usually belongs to another series.
    const link=img.closest("a[href]");
    if(link&&link.origin===location.origin&&link.pathname.replace(/\/$/,"")!==location.pathname.replace(/\/$/,"")&&!/\.(jpe?g|png|webp)$/i.test(link.pathname))score-=4;
    if(score>=4)found.push({url:src,score,shown:true});
  }
  found.sort((a,b)=>b.score-a.score);
  const urls=found.slice(0,2);
  for(const url of named)if(!urls.some(x=>x.url===url))urls.push({url,shown:false});
  return {waiting,urls:urls.slice(0,4)};
}

// Decodes an image and returns it as a JPEG of at most 1264x1680.
async function coverImage(blob,gray){
  const bm=await createImageBitmap(blob);
  try{
    const k=Math.min(1,1264/bm.width,1680/bm.height),c=surface(bm.width*k,bm.height*k),ctx=c.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
    ctx.imageSmoothingQuality="high";
    if(gray)ctx.filter="grayscale(1)";
    ctx.drawImage(bm,0,0,c.width,c.height);
    return {blob:await jpeg(c),w:c.width,h:c.height,shape:bm.height/bm.width,width:bm.width};
  }finally{bm.close()}
}

// The series page of a link: known for some sites, found on the chapter page for others.
async function seriesPage(k,link,signal){
  if(k.key==="dao")return DAO_HOST+"/truyen-tranh/"+k.slug;
  if(k.key==="hi")return k.prefix.slice(0,-"/chuong-".length);
  if(k.series)return k.series;
  return seriesCandidate(await scanReaderPage(link,signal),new URL(link));
}

// Opens the series page in a background tab and returns its cover, or null.
async function siteCover(url,gray,signal){
  // Site logos and wide share banners are often offered as the page image.
  const usable=async blob=>{
    try{const c=await coverImage(blob,gray);return c.width>=150&&c.shape>=1.1&&c.shape<=2?c:null}catch{return null}
  };
  const same=t=>t?.url&&!t.pendingUrl&&normalized(t.url)===normalized(url);
  const tab=await chrome.tabs.create({url,active:false});
  try{
    let state=null;
    for(let i=0;i<40;i++){
      await wait(400);signal.throwIfAborted();
      const t=await chrome.tabs.get(tab.id);
      if(t.status!=="complete"&&i<15||!same(t))continue;
      const [data]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:coverSnapshot}).catch(()=>[]);
      state=data?.result??state;
      if(state?.urls.length&&!state.waiting&&i>=2)break;
    }
    if(!state?.urls.length)return null;
    let parts;
    for(const {url:address,shown} of state.urls){
      signal.throwIfAborted();
      // Works where the site access already granted covers the image host.
      const blob=await fetch(address,{credentials:"omit",signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
        .then(r=>r.ok?r.blob():null).catch(()=>null);
      const direct=blob&&await usable(blob);
      if(direct)return direct;
      signal.throwIfAborted();
      if(!shown||!await chrome.permissions.contains({permissions:["pageCapture"]}))continue;
      // Otherwise take it from Chrome's local copy of the page.
      if(!parts){
        if(!same(await chrome.tabs.get(tab.id)))return null;
        const saved=await chrome.pageCapture.saveAsMHTML({tabId:tab.id});
        parts=saved?mhtmlImages(await saved.text()):new Map();
      }
      const copy=parts.get(address)?.();
      const local=copy&&await usable(copy);
      if(local)return local;
    }
    return null;
  }finally{await chrome.tabs.remove(tab.id).catch(()=>{})}
}

// Covers read during this visit, by series page.
const covers=new Map();
// Returns a function that finds the cover once, the first time a book needs it.
function coverFinder({file,source,link,series,gray},signal){
  let result;
  async function find(){
    if(file){
      try{return await coverImage(file,gray)}catch{throw Error("The cover image could not be read. Choose a JPEG, PNG or WebP.")}
    }
    if(!source)return null;
    try{
      report("Looking for the series cover");
      const page=series||await seriesPage(source,link,signal),key=page+"|"+gray;
      if(page&&!covers.has(key)){
        const cover=await siteCover(page,gray,signal);
        if(cover)covers.set(key,cover);
      }
      const cover=page&&covers.get(key)||null;
      log(cover?"Series cover added":"No series cover found. Page 1 is the cover.");
      return cover;
    }catch{
      // A missing cover never stops a book.
      signal.throwIfAborted();
      log("No series cover found. Page 1 is the cover.");
      return null;
    }
  }
  return ()=>result??=find();
}
