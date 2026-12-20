"use strict";
// Generic reader discovery. No network calls are made to image hosts.
function chapterNumber(value){
  const u=new URL(value);
  const m=u.pathname.match(/(?:^|[-_/])(?:chapter|chuong|chap|ch|episode|ep|c)[-_/ ]*(\d{1,5})(?!\d|[.,]\d)/i);
  if(m)return Number(m[1]);
  for(const name of ["chapter","chap","ch","episode","ep"]){
    const v=u.searchParams.get(name);
    if(v && /^\d+$/.test(v))return Number(v);
  }
  return null;
}
// Both sites use chapter-12-5 for 12.5. TruyenVN also lists dotted aliases.
function numberedSeries(u){
  const pattern=u.hostname==="truyenvn.my"?/^([/]truyen-tranh[/][\w-]+)(?:\/chapter-(\d+(?:[.-]\d+)?))?\/?$/i:
    u.hostname==="truyenqq.com.vn"?/^(\/[\w-]+)(?:\/chapter-(\d+(?:[.-]\d+)?))?\/?$/i:null;
  const match=pattern?.exec(u.pathname);
  if(match)return {series:u.origin+match[1],number:match[2]?.replace("-",".")};
}
function genericSite(u){
  u.hash="";
  const known=numberedSeries(u);
  if(known)return {key:"auto",slug:u.hostname+"/Series-"+known.series.split("/").pop(),
    series:known.series,chapter:Number(known.number??1),numbered:!!known.number,
    requiresList:!known.number||known.number.includes("."),url:u.href,origins:[u.origin+"/*"]};
  const parts=u.pathname.split("/").filter(Boolean);
  const segment=parts.at(-1)||"";
  const label=segment.replace(/(?:^|[-_])(?:chapter|chuong|chap|ch|episode|ep|c)[-_ ]*\d+.*$/i,"");
  const part=(label && !/^\d+$/.test(label)?label:parts.at(-2))||"Reader";
  const name=part.replace(/[^a-z0-9_-]+/gi,"-").slice(0,70)||"Reader";
  return {key:"auto",slug:u.hostname+"/Series-"+name,chapter:chapterNumber(u.href)??1,
    numbered:chapterNumber(u.href)!==null,url:u.href,origins:[u.origin+"/*"]};
}
function normalized(url){
  const u=new URL(url);
  return u.origin+u.pathname.replace(/\/$/,"")+u.search;
}
function nextURL(state,chapter,current,seen){
  const from=new URL(current),num=chapterNumber(current);
  const ranked=new Map();
  for(const link of state.links){
    let u;
    try{u=new URL(link.url,current)}catch{continue}
    if(u.origin!==from.origin || u.username || u.password)continue;
    u.hash="";
    if(seen.has(normalized(u.href)))continue;
    const dest=chapterNumber(u.href);
    if(dest!==null && dest!==chapter+1)continue;
    const parent=from.pathname.slice(0,from.pathname.lastIndexOf("/")+1);
    const sameParent=u.pathname.slice(0,u.pathname.lastIndexOf("/")+1)===parent;
    const label=link.label.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
    const next=link.next || /\b(next|chuong sau|chap sau|tiep theo|chap tiep|chuong tiep|next chapter)\b/.test(label);
    const numbered=dest===chapter+1 && num===chapter && sameParent && parent!=="/";
    if(!next&&!numbered)continue;
    const score=(link.next?12:0)+(next?6:0)+(numbered?4:0)+(sameParent?1:0);
    ranked.set(u.href,Math.max(score,ranked.get(u.href)||0));
  }
  const choices=[...ranked].sort((a,b)=>b[1]-a[1]);
  if(!choices.length || choices[0][1]===choices[1]?.[1])return null;
  return choices[0][0];
}

// Serialized into the specific reader tab by chrome.scripting.
function inspectGeneric(path,chapter,custom,nextSelector){
  if(location.pathname!==path || document.readyState==="loading")return {};
  const links=[];
  try{
    const anchors=nextSelector?document.querySelectorAll(nextSelector):document.querySelectorAll("a[href],link[rel~=next],select option");
    for(const a of anchors){
      const url=a.href||a.value;
      if(!url || (!a.href && !/^(?:https:\/\/|\/|\.\.?\/)/.test(url)))continue;
      links.push({url,label:[a.title,a.getAttribute("aria-label"),a.textContent,a.className].join(" ").slice(0,240),
        next:!!nextSelector||a.relList?.contains("next")||false});
    }
  }catch{return {error:"Check the next-link CSS selector."}}
  const valid=i=>i.tagName==="IMG" && i.getClientRects().length && !i.closest("header,footer,nav,aside,[hidden],[aria-hidden=true]") &&
    !/(?:^|[\s_/-])(avatar|emoji|banner|advert|logo|icon|spinner|thumbnail)(?:[\s_./-]|$)/i.test(i.className+" "+i.alt);
  const all=Array.from(document.images).filter(valid);
  let group=[],method="";
  if(custom){
    try{group=Array.from(document.querySelectorAll(custom)).filter(i=>i.tagName==="IMG"&&i.getClientRects().length)}
    catch{return {error:"Check the image CSS selector."}}
    method="Custom selector";
  }else{
    const labels=new Map();
    for(const img of all){
      const m=img.alt.match(/^(.*?)(?:trang|page|ảnh số|image)\s*[:#-]?\s*(\d+)(?:\s*(?:\/|of)\s*\d+)?\s*$/i);
      if(!m)continue;
      const k=m[1].trim();
      if(!labels.has(k))labels.set(k,[]);
      labels.get(k).push([img,Number(m[2])]);
    }
    const ordered=[...labels.values()].sort((a,b)=>b.length-a.length)[0];
    if(ordered?.length>=2){
      const base=ordered[0][1];
      if(base>1 || ordered.some((v,i)=>v[1]!==base+i))return {error:"Reader page numbers are missing or out of order. Check the image selector."};
      const ch=ordered[0][0].alt.match(/(?:chương|chapter|chap)\s*[:#-]?\s*(\d+(?:\.\d+)?)\b/i);
      if(ch && Number(ch[1])!==chapter)return {error:"Chapter number on the page differs from the requested chapter."};
      group=ordered.map(v=>v[0]);method="Numbered pages";
    }else{
      const selector=".reading-content,.reading-detail,#readerarea,#reader-area,#chapter-content,.chapter-content,.chapter-images,.reader-content,.manga-reader,.comic-reader,.webtoon-viewer,.chapter-body,[data-reader]";
      const pools=new Map();
      for(const img of all){
        const width=img.getBoundingClientRect().width;
        if(width<180 && !img.dataset.src && !img.dataset.original && img.loading!=="lazy")continue;
        if(img.complete && img.naturalWidth && img.naturalWidth<240 && width<220)continue;
        const root=img.closest(selector)||img.parentElement?.parentElement;
        if(!root)continue;
        if(!pools.has(root))pools.set(root,[]);
        pools.get(root).push(img);
      }
      const candidates=[...pools].filter(([root,list])=>list.length>=2 &&
        (root.matches(selector)||list.filter(i=>i.getBoundingClientRect().width>=220 && i.naturalWidth>=320 && i.naturalHeight>=250).length>=Math.min(2,list.length)));
      candidates.sort((a,b)=>(b[0].matches(selector)?10000:0)+b[1].length-(a[0].matches(selector)?10000:0)-a[1].length);
      group=candidates[0]?.[1]||[];method="Reader image group";
    }
  }
  if(!group.length)return {links};
  const items=[];
  for(const img of group){
    const src=img.currentSrc||img.src;
    if(!img.complete || img.naturalWidth<100 || !/^https:\/\//i.test(src)){
      img.scrollIntoView({block:"center",behavior:"instant"});
      break;
    }
    items.push({url:src,width:img.naturalWidth,height:img.naturalHeight});
  }
  if(items.length===group.length)group.at(-1).scrollIntoView({block:"end",behavior:"instant"});
  return {items,total:group.length,links,method};
}

async function genericReader(url,n,signal,onlyLinks=false){
  if(readerId)await chrome.tabs.update(readerId,{url,active:true});
  else readerId=(await chrome.tabs.create({url,active:true})).id;
  $("reader").hidden=false;
  let previous="",lastChange=Date.now(),stable=0;
  const start=Date.now();
  for(;;){
    signal.throwIfAborted();await wait(400);
    const tab=await chrome.tabs.get(readerId);
    let state;
    if(tab.url && !tab.pendingUrl && normalized(tab.url)===normalized(url)){
      try{
        const [result]=await chrome.scripting.executeScript({target:{tabId:readerId},func:inspectGeneric,
          args:[new URL(tab.url).pathname,n,$("pagesSelector").value.trim(),$("nextSelector").value.trim()]});
        state=result.result;
      }catch(e){if(tab.status==="complete" && Date.now()-start>12000)throw e}
    }
    if(state?.error)throw Error(state.error);
    if(onlyLinks && state?.links?.length && state.total)return state;
    if(!state?.total){
      if(Date.now()-start>6000)report("Waiting for chapter "+n+". Check verification or set an image selector.");
      if(Date.now()-start>180000)throw Error("No reader found. Check the URL, verification and image selector.");
      continue;
    }
    const count=state.items.length;
    report("Chapter "+n+" · "+state.method+" · "+count+" of "+state.total);
    const stamp=count+"/"+state.total;
    if(stamp!==previous){lastChange=Date.now();previous=stamp;stable=0}
    if(count===state.total && ++stable>=3){
      if(new Set(state.items.map(i=>i.url)).size!==count)throw Error("Repeated image or placeholder. Check the image selector.");
      log(state.method+" · "+count+" images");
      return state;
    }
    if(Date.now()-lastChange>45000)throw Error("Image "+(count+1)+" failed to load. Check the reader or try a narrower selector.");
  }
}
