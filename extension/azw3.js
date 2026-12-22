"use strict";
// Fixed-layout AZW3 (KF8) for image pages, so a Kindle can open the book over
// USB without kindlegen or a conversion in calibre. Needs files.js.
//
// The file is a Palm database: a list of numbered records.
//   0        header, EXTH metadata, title
//   1..n     text: the markup of every page, then one stylesheet
//   then     indexes (chunks, skeletons, contents), page images, FDST, FLIS, FCIS, end
// Each page is a "skeleton" (html, head, empty body) followed by one "chunk"
// (what goes inside the body). The markup is ASCII, so a 4096-byte text record
// never cuts a character in half.
const NONE=0xffffffff;
const base32=(n,digits=1)=>n.toString(32).toUpperCase().padStart(digits,"0");
const u32=(...values)=>{
  const out=new Uint8Array(4*values.length),view=new DataView(out.buffer);
  values.forEach((v,i)=>view.setUint32(4*i,v));
  return out;
};
const u16=v=>Uint8Array.of(v>>8&255,v&255);
function joinBytes(parts){
  const list=parts.map(p=>typeof p==="string"?encode(p):p);
  const out=new Uint8Array(list.reduce((n,p)=>n+p.length,0));
  let at=0;
  for(const p of list){out.set(p,at);at+=p.length}
  return out;
}
const align4=bytes=>bytes.length%4?joinBytes([bytes,new Uint8Array(4-bytes.length%4)]):bytes;
// Big-endian, 7 bits per byte, the last byte marked with the high bit.
function varint(n){
  const out=[n&127|128];
  while(n>127){n=Math.floor(n/128);out.unshift(n&127)}
  return Uint8Array.from(out);
}

// Strings used by an index. An offset is the record number * 0x10000 + position.
function stringTable(strings){
  const records=[],offsets=[];
  let parts=[],size=0;
  const flush=()=>{if(size)records.push(align4(joinBytes(parts)));parts=[];size=0};
  for(const s of strings){
    let bytes=encode(s);
    if(bytes.length>1000)bytes=encode([...s].slice(0,250).join(""));
    const length=varint(bytes.length);
    if(size+length.length+bytes.length>0xfb00)flush();
    offsets.push(records.length*0x10000+size);
    parts.push(length,bytes);size+=length.length+bytes.length;
  }
  flush();
  return {records,offsets};
}
// tags: [number, values per entry, bit mask]. entries: [name, control byte, values].
// Returns the index header record, its data records, then its strings.
function indexRecords(tags,entries,strings=[]){
  const HEAD=192,blocks=[];
  let block;
  for(const [name,control,values] of entries){
    const key=encode(name),raw=joinBytes([Uint8Array.of(key.length),key,Uint8Array.of(control),...values.map(varint)]);
    if(!block||HEAD+block.size+raw.length+2*block.offsets.length+1048>0x10000)blocks.push(block={size:0,parts:[],offsets:[]});
    block.offsets.push(u16(HEAD+block.size));
    block.parts.push(raw);block.size+=raw.length;block.last=key;
  }
  const data=blocks.map(b=>{
    const body=align4(joinBytes(b.parts));
    return joinBytes(["INDX",u32(HEAD,0,1,0,HEAD+body.length,b.offsets.length,NONE,NONE),new Uint8Array(156),
      body,align4(joinBytes(["IDXT",...b.offsets]))]);
  });
  const tagx=joinBytes(["TAGX",u32(12+4*(tags.length+1),1),...tags.map(t=>Uint8Array.of(...t,0)),Uint8Array.of(0,0,0,1)]);
  const geometry=[],places=[];
  let at=HEAD+tagx.length;
  for(const b of blocks){
    const g=joinBytes([Uint8Array.of(b.last.length),b.last,u16(b.offsets.length)]);
    places.push(u16(at));geometry.push(g);at+=g.length;
  }
  const shape=align4(joinBytes(geometry));
  const header=joinBytes(["INDX",u32(HEAD,0,0,2,HEAD+tagx.length+shape.length,blocks.length,65001,NONE,entries.length,0,0,0,strings.length),
    new Uint8Array(124),u32(HEAD,0,0),tagx,shape,align4(joinBytes(["IDXT",...places]))]);
  return [header,...data,...strings];
}

const KINDLE_LANGUAGE={vi:42,en:9,ja:17,ko:18,zh:4,fr:12};
// A small copy of the cover for the library.
async function thumbnail(blob){
  if(typeof createImageBitmap==="undefined")return blob;
  const bm=await createImageBitmap(blob);
  try{
    const k=Math.min(1,330/bm.width,470/bm.height),c=surface(bm.width*k,bm.height*k),ctx=c.getContext("2d");
    ctx.imageSmoothingQuality="high";ctx.drawImage(bm,0,0,c.width,c.height);
    return await jpeg(c);
  }finally{bm.close()}
}
// pages: [{blob (JPEG),w,h}]. opt: {lang, dir, size "1264x1680", toc [{title,index}], cover {blob}}.
async function buildAzw3(pages,title,opt,signal){
  signal?.throwIfAborted();
  if(!pages.length)throw Error("No pages to save.");
  title=title.replace(/[\x00-\x1f]/g," ").trim()||"Book";
  const css="html,body{margin:0;padding:0;width:100%;height:100%}div{margin:0;padding:0;text-align:center}img{display:block;margin:0;padding:0;width:100%;height:100%;object-fit:contain}";

  // Page markup, and where each page and its chunk start.
  const markup=[],skeletons=[],chunks=[],selectors=[];
  let at=0;
  pages.forEach(({w,h},i)=>{
    const aid=base32(2*i);
    const open='<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Page '+(i+1)+'</title><meta name="viewport" content="width='+w+', height='+h+'"/><link rel="stylesheet" type="text/css" href="kindle:flow:0001?mime=text/css"/></head><body aid="'+aid+'">';
    const close="</body></html>";
    const chunk='<div aid="'+base32(2*i+1)+'"><img src="kindle:embed:'+base32(i+1,4)+'?mime=image/jpeg" width="'+w+'" height="'+h+'" alt="Page '+(i+1)+'"/></div>';
    skeletons.push({start:at,length:open.length+close.length});
    chunks.push({insert:at+open.length,length:chunk.length});
    selectors.push("P-//*[@aid='"+aid+"']");
    markup.push(open,close,chunk);
    at+=open.length+close.length+chunk.length;
  });
  const text=encode(markup.join("")+css),markupEnd=at;

  const records=[null];
  for(let i=0;i<text.length;i+=4096)records.push(joinBytes([text.subarray(i,i+4096),Uint8Array.of(0)]));
  const textRecords=records.length-1,stored=text.length+textRecords;
  if(stored%4)records.push(new Uint8Array(4-stored%4));
  const firstNonText=records.length;
  const add=list=>{const index=records.length;records.push(...list);return index};

  const paths=stringTable(selectors);
  const chunkIndex=add(indexRecords([[2,1,1],[3,1,2],[4,1,4],[6,2,8]],
    chunks.map((c,i)=>[String(c.insert).padStart(10,"0"),15,[paths.offsets[i],i,i,0,c.length]]),paths.records));
  // The skeleton values are stored twice, as Amazon's own files do.
  const skeletonIndex=add(indexRecords([[1,1,3],[6,2,12]],
    skeletons.map((s,i)=>["SKEL"+String(i).padStart(10,"0"),10,[1,1,s.start,s.length,s.start,s.length]])));
  const toc=opt.toc?.length?opt.toc:[{title,index:0}];
  const labels=stringTable(toc.map(c=>c.title)),digits=Math.max(2,(toc.length-1).toString(16).length);
  const contentsIndex=add(indexRecords([[1,1,1],[2,1,2],[3,1,4],[4,1,8],[21,1,16],[22,1,32],[23,1,64],[6,2,128]],
    toc.map((c,i)=>{
      const start=chunks[c.index].insert,end=toc[i+1]?chunks[toc[i+1].index].insert:markupEnd;
      return [i.toString(16).toUpperCase().padStart(digits,"0"),1|2|4|8|128,[start,end-start,labels.offsets[i],0,c.index,0]];
    }),labels.records));

  // calibre rewrites the cover and thumbnail when it sends a book, so they are
  // copies: pointing them at page 1 would make it recompress that page.
  const cover=opt.cover?.blob||pages[0].blob;
  const firstImage=add([...pages.map(p=>p.blob),cover,await thumbnail(cover)]);
  signal?.throwIfAborted();
  const fdst=add([joinBytes(["FDST",u32(12,2,0,markupEnd,markupEnd,text.length)])]);
  const flis=add([joinBytes(["FLIS",u32(8,0x410000,0,NONE,0x10003,3,1,NONE)])]);
  const fcis=add([joinBytes(["FCIS",u32(20,16,2,0,text.length,0,40,0,40,8,0x10001,0)])]);
  add([Uint8Array.of(0xe9,0x8e,13,10)]);
  if(records.length>65000)throw Error("Too many pages for one AZW3. Choose fewer chapters.");

  // EXTH metadata. 122-128 are what make the Kindle treat it as a comic.
  const rtl=opt.dir==="rtl",id=crypto.randomUUID();
  const meta=[[100,"Chapter Shelf"],[113,id],[504,id],[501,"EBOK"],[503,title],[524,opt.lang||"und"],
    [122,"true"],[123,"comic"],[124,"none"],[126,opt.size||pages[0].w+"x"+pages[0].h],[127,"true"],[128,"true"],
    [525,rtl?"horizontal-rl":"horizontal-lr"],[527,rtl?"rtl":"ltr"],
    [125,u32(pages.length+2)],[131,u32(0)],[201,u32(pages.length)],[202,u32(pages.length+1)],[203,u32(0)],[129,"kindle:embed:"+base32(pages.length+2,4)],
    [204,u32(200)],[205,u32(2)],[206,u32(9)],[207,u32(0)]
  ].map(([type,value])=>{const v=typeof value==="string"?encode(value):value;return joinBytes([u32(type,v.length+8),v])});
  const metaBytes=joinBytes(meta);
  const exth=joinBytes(["EXTH",u32(metaBytes.length+12,meta.length),metaBytes,new Uint8Array(4-metaBytes.length%4)]);

  const name=encode(title),head=new Uint8Array(280),view=new DataView(head.buffer);
  const set=(pos,...values)=>values.forEach((v,i)=>view.setUint32(pos+4*i,v));
  const uid=crypto.getRandomValues(new Uint32Array(1))[0];
  view.setUint16(0,1);                       // no compression
  set(4,text.length);view.setUint16(8,textRecords);view.setUint16(10,4096);
  head.set(encode("MOBI"),16);
  set(20,264,2,65001,uid,8);                 // header length, book, UTF-8, id, version
  head.fill(255,40,80);
  set(80,firstNonText,280+exth.length,name.length,KINDLE_LANGUAGE[opt.lang]||0);
  set(104,8,firstImage);
  set(128,0x50);                             // EXTH follows
  set(164,NONE,NONE);
  set(192,fdst,2,fcis,1,flis,1);
  set(224,NONE,0,NONE,NONE,1,contentsIndex,chunkIndex,skeletonIndex,NONE,NONE,NONE,0,NONE,0);
  // The zeros leave room for calibre to edit the metadata in place.
  records[0]=joinBytes([head,exth,name,new Uint8Array(8192+3-(name.length+3)%4)]);

  // Palm database: name, dates, record offsets, records.
  const plain=title.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/Đ/g,"D").replace(/[^A-Za-z0-9]+/g,"_").slice(0,31);
  const now=Math.floor(Date.now()/1000);
  const pdb=joinBytes([encode(plain.padEnd(32,"\0")),u32(0,now,now,0,0,0,0),"BOOKMOBI",u32(2*records.length-1,0),u16(records.length)]);
  const table=[];
  let offset=pdb.length+8*records.length+2;
  records.forEach((r,i)=>{table.push(offset,2*i);offset+=r.size??r.length});
  if(offset>=2**32)throw Error("The book is too large.");
  return new Blob([pdb,u32(...table),new Uint8Array(2),...records],{type:"application/octet-stream"});
}
