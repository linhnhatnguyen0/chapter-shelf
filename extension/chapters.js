"use strict";
function chapterRanges(s){
  return s.trim().replace(/\s*[-–]\s*/g,"-").split(/[,\s;]+/).map(x=>{
    if(!/^\d+(\.\d+)?(-\d+(\.\d+)?)?$/.test(x))throw Error("Enter ranges such as 1-5, 8, 129.1");
    const [a,b=a]=x.split("-").map(Number);
    if(a>b)throw Error("A range is reversed: "+x);
    return [a,b];
  });
}
// File label: 0002.5, with the chapter id when two chapters share a number.
const chapterLabel=c=>c.n.replace(/^\d+/,m=>m.padStart(4,"0"))+(c.dup?" ("+c.id+")":"");

function chapterSource(link){
  if(new URL(link).origin===DAO_HOST){
    const {slug}=daoParse(link);
    return {key:"dao",slug,requiresList:true,access:{origins:DAO_ORIGINS},
      list:signal=>daoChapters(link,signal),images:daoChapterImages,
      output:(c,name)=>({base:"Chapter Shelf/Daomeoden/"+slug+"/"+name,key:"dao|"+c.url}),
      bookKey:chosen=>"dao|"+chosen.map(c=>c.url).join(",")};
  }
  const site=parse(link),auto=site.key==="auto";
  return {...site,access:{origins:site.origins||sites[site.key].origins,permissions:site.key==="net"?[]:["pageCapture"]},
    list:signal=>discoverChapters(site,link,signal),
    async images(c,signal){
      const dashboard=(await chrome.tabs.getCurrent()).id,n=Number(c.n);
      const state=auto?await genericReader(c.url,n,signal):null;
      return readerFiles(site,n,auto?c.url:null,state,signal,dashboard,"Chapter "+c.n);
    },
    async output(c,name){
      const base="Chapter Shelf/"+site.slug+"/"+name;
      return {base,key:auto?await readerKey(base,normalized(c.url)):base};
    },
    bookKey:chosen=>JSON.stringify([site.slug,chosen.map(c=>c.url),auto?$("pagesSelector").value:""])};
}

// Executed in the isolated world. Only collect same-origin destinations.
function chapterSnapshot(){
  function row(raw,label){
    if(!raw||raw.startsWith("#")||/^\d+$/.test(raw))return;
    try{
      const u=new URL(raw,document.baseURI);
      if(u.origin!==location.origin||u.username||u.password)return;
      u.hash="";
      return {url:u.href,label:label.trim().slice(0,160)};
    }catch{}
  }
  const links=[];
  for(const a of document.links){
    const item=row(a.getAttribute("href"),a.innerText||a.title||a.textContent);
    if(!item)continue;
    item.crumb=!!a.closest('[class*="breadcrumb"],[aria-label*="breadcrumb" i],h1,h2');
    links.push(item);
  }
  const menus=Array.from(document.querySelectorAll("select"),s=>
    Array.from(s.options,o=>row(o.dataset.url||o.getAttribute("value"),o.text)).filter(Boolean));
  return {links,menus,title:document.querySelector("h1")?.innerText};
}
// Hinettruyen also has an unrelated "Xem thêm" in the synopsis.
// Expand only the series chapter list, and wait for its asynchronous rows.
function hiSeriesRows(expected,previousCount){
  if(location.origin+location.pathname.replace(/\/$/,"")!==expected)return null;
  const panel=document.querySelector(".list-chapter");
  const links=Array.from((panel||document).querySelectorAll('a[href*="/chuong-"]'),a=>a.href)
    .filter(url=>url.startsWith(expected+"/chuong-"));
  const count=new Set(links).size;
  if(!count||count<=previousCount)return null;
  const more=panel?.querySelector("a.view-more,button.view-more");
  // The live control has a "hidden" class even when it is clickable.
  if(more&&more.getClientRects().length&&getComputedStyle(more).visibility==="visible"){
    if(!/xem thêm/i.test(more.textContent))return null;
    if(more.tagName==="A"&&more.href&&more.href.split("#")[0]!==location.href.split("#")[0])return null;
    more.click();
    return {expanded:count};
  }
  return {links:links.map(url=>({url})),title:document.querySelector("h1")?.innerText};
}
// Ignore the first/latest shortcuts while the actual list is still loading.
// TruyenQQ only styles the first 100 links with .chapter-name.
function numberedSeriesRows(){
  const selector=location.hostname==="truyenvn.my"?".wp-manga-chapter a[href]":'a[href*="/chapter-"]';
  const links=Array.from(document.querySelectorAll(selector))
    .filter(a=>/chapter\s/i.test(a.textContent))
    .map(a=>({url:a.href}));
  if(!links.length)return null;
  return {links,title:document.querySelector("h1")?.innerText};
}
async function scanReaderPage(url,signal,snapshot=chapterSnapshot){
  const hi=snapshot===hiSeriesRows,special=snapshot!==chapterSnapshot;
  signal.throwIfAborted();
  const tab=await chrome.tabs.create({url,active:false});
  let previous,own=true,expanded=0;
  try{
    for(let i=0;i<(special?120:32);i++){
      await wait(400);signal.throwIfAborted();
      const t=await chrome.tabs.get(tab.id);
      if(t.pendingUrl||t.status!=="complete")continue;
      if(special&&t.url&&normalized(t.url).split("?")[0]===normalized(url).split("?")[0]){
        if(i===12)report(hi?"Waiting for Hinettruyen. Check the series tab for verification.":"Check the series tab for verification.");
      }else if(!t.url||normalized(t.url)!==normalized(url)){own=false;break}
      const script={func:snapshot,args:hi?[url,expanded]:[]};
      const [data]=await chrome.scripting.executeScript({target:{tabId:tab.id},...script}).catch(e=>{
        if(!special)throw e;
        return [];
      });
      const result=data?.result;
      if(!result){previous=null;continue}
      if(result.expanded){
        expanded=result.expanded;
        previous=null;
        report("Loading the full Hinettruyen list…");
        continue;
      }
      const signature=JSON.stringify(result);
      if(previous===signature&&i>=2)return result;
      previous=signature;
    }
  }finally{if(own)await chrome.tabs.remove(tab.id).catch(()=>{})}
  if(hi)throw Error("Hinettruyen did not finish loading. Open the series in Chrome, check verification and retry Load Chapter List.");
  throw Error("Could not read the chapter page.");
}

function listedNumber(url){
  const u=new URL(url),ep=u.searchParams.get("episode_no");
  if(ep&&/^\d+$/.test(ep))return Number(ep);
  const m=u.pathname.match(/(?:^|[-_/])(?:chapter|chuong|chap|ch|episode|ep|c)[-_/ ]*(\d{1,5}(?:\.\d+)?)(?!\d)/i);
  return m?Number(m[1]):chapterNumber(url);
}
function seriesCandidate(page,start){
  const title=start.searchParams.get("title_no");
  let best=0,result;
  for(const {url,label,crumb} of page.links){
    const u=new URL(url);
    if(normalized(url)===normalized(start.href)||listedNumber(url)!=null)continue;
    const score=title&&u.searchParams.get("title_no")===title&&/\/list\/?$/.test(u.pathname)?6:
      /all chapters|chapter list|danh sách chương|tất cả chương|all episodes|episode list|archives?|^series$/i.test(label)?5:
      /^\/manga\/\d+\//.test(u.pathname)||/\/webcomic\/?(?:index\.html)?$/.test(u.pathname)?4:
      u.pathname.length>1&&start.pathname.startsWith(u.pathname.replace(/\/$/,"")+"/")?3:
      crumb&&u.pathname!=="/"?2:0;
    if(score>=best&&score){best=score;result=url}
  }
  return result;
}
async function discoverNumberedSeries(site,start,signal){
  const path=start.pathname.replace(/\/$/,"");
  const page=await scanReaderPage(site.series,signal,numberedSeriesRows);
  const chapters=new Map();
  for(const {url} of page.links){
    const u=new URL(url),entry=numberedSeries(u);
    if(u.username||u.password||entry?.series!==site.series||!entry.number)continue;
    const n=entry.number;
    if(!chapters.has(n)||u.pathname.replace(/\/$/,"")===path){
      chapters.set(n,{n,url:u.origin+u.pathname});
    }
  }
  const title=page.title?.trim()||site.series.split("/").pop();
  const list=[...chapters.values()].sort((a,b)=>a.n-b.n);
  if(!list.length)throw Error("Could not read the chapter page.");
  const direct=new Set(),current=chapters.get(numberedSeries(start).number);
  if(current)direct.add(current.url);
  return {title,list,direct};
}

async function discoverChapters(site,link,signal){
  if(site.series)return discoverNumberedSeries(site,new URL(link),signal);
  const start=new URL(link),direct=new Set(),auto=site.key==="auto";
  const titleId=start.searchParams.get("title_no");
  const parent=start.pathname.slice(0,start.pathname.lastIndexOf("/")+1);
  const manga=start.pathname.match(/^\/chapters\/(\d+)-/);
  function collect(rows,menu=false){
    const found=new Map();
    for(const {url,label} of rows){
      const u=new URL(url);
      if(u.origin!==start.origin||u.username||u.password)continue;
      let n,href=url;
      if(auto){
        if(titleId&&u.searchParams.get("title_no")!==titleId)continue;
        if(manga&&!u.pathname.startsWith("/chapters/"+manga[1]+"-"))continue;
        if(!titleId&&!manga&&parent!=="/"&&!u.pathname.startsWith(parent))continue;
        n=listedNumber(url);
        if(n==null&&menu)n=label.match(/^(?:(?:chapter|episode|chap|chương)\s*)?#?(\d+(?:\.\d+)?)\b/i)?.[1];
        if(n==null)continue;
      }else{
        const other=parse(url);
        if(other.prefix!==site.prefix||!u.pathname.match(/(?:-chap-\d+|\/chuong-\d+(?:\.\d+)?)\/?$/))continue;
        n=other.chapter;href=site.prefix+n;
      }
      found.set(normalized(href),{url:href,n:String(n)});
    }
    return [...found.values()].sort((a,b)=>a.n-b.n||a.url.localeCompare(b.url));
  }
  let list=[],series,cover,title=site.slug.split("/").pop().replace(/^Series-/,"");
  try{
    if(site.key==="hi")series=cover=site.prefix.slice(0,-"/chuong-".length);
    else{
      const page=await scanReaderPage(link,signal);
      list=page.menus.map(rows=>collect(rows,true)).find(rows=>rows.length>1&&rows.some(c=>normalized(c.url)===normalized(link)))||[];
      cover=seriesCandidate(page,start);
      if(!list.length){
        series=cover;
        const inline=collect(page.links);
        if(!series&&inline.length>=3&&inline.some(c=>normalized(c.url)===normalized(link)))list=inline;
      }
    }
    if(!list.length&&series){
      const page=await scanReaderPage(series,signal,site.key==="hi"?hiSeriesRows:chapterSnapshot);
      title=page.title?.trim()||title;
      list=collect(page.links);
    }
  }catch(e){signal.throwIfAborted();if(site.key==="hi")throw e;log(e.message)}
  const counts=new Map();
  for(const c of list){
    counts.set(c.n,(counts.get(c.n)||0)+1);
    if(auto?(normalized(c.url)===normalized(link)||titleId&&listedNumber(link)===Number(c.n)):start.pathname.replace(/\/$/,"")===new URL(c.url).pathname)direct.add(c.url);
  }
  for(const [i,c] of list.entries())if(counts.get(c.n)>1){c.dup=true;c.id=String(i+1)}
  return {title,list,direct,series:cover};
}

