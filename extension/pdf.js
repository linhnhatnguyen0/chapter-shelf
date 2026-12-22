"use strict";
// PDF source: renders each PDF page with the bundled PDF.js and places it on
// Kindle pages with placeImage (files.js). Nothing leaves this computer.
const pdfjs=import("./pdfjs/pdf.min.mjs").then(lib=>{
  lib.GlobalWorkerOptions.workerSrc=chrome.runtime.getURL("pdfjs/pdf.worker.min.mjs");
  return lib;
});
async function openPdf(file){
  const lib=await pdfjs;
  const url=dir=>chrome.runtime.getURL("pdfjs/"+dir+"/");
  const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),useWasm:false,
    cMapUrl:url("cmaps"),cMapPacked:true,standardFontDataUrl:url("standard_fonts"),
    iccUrl:url("iccs"),useWorkerFetch:false,stopAtErrors:true,isEvalSupported:false});
  try{return await task.promise}
  catch(err){await task.destroy();throw err}
}
const pdfScreen=o=>{const [w,h]=o.size.split("x").map(Number);return {w,h,mode:o.mode,dir:o.dir,gray:!o.color}};
// The artwork box inside white margins, when it is clearly wider than tall.
function pdfBounds(c){
  const {width:w,height:h}=c;
  const pixels=c.getContext("2d").getImageData(0,0,w,h).data;
  let left=w,top=h,right=-1,bottom=-1;
  for(let y=0;y<h;y++)for(let x=0,k=y*w*4;x<w;x++,k+=4){
    if(pixels[k]>=248 && pixels[k+1]>=248 && pixels[k+2]>=248)continue;
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(right-left<=(bottom-top)*1.04 || right-left<w*.5 || bottom-top<h*.05)return [0,0,w,h];
  left=Math.max(0,left-3);top=Math.max(0,top-3);
  return [left,top,Math.min(w,right+4)-left,Math.min(h,bottom+4)-top];
}
// A page about twice the screen height or more (a long strip saved as a PDF page)
// is cut into several Kindle pages, each rendered on its own at full width.
async function pdfTall(p,base,s){
  const small=p.getViewport({scale:Math.min(400/base.width,16000/base.height)});
  const probe=surface(small.width,small.height),rows=[];
  let cuts;
  try{
    await p.render({canvasContext:probe.getContext("2d"),viewport:small,background:"#fff"}).promise;
    await analyze({blob:probe},probe.width,rows,new AbortController().signal);
    cuts=tallCuts(rows,probe.width,Math.round(probe.width*s.h/s.w));
  }finally{probe.width=probe.height=1}
  const scale=s.w/base.width,ratio=base.height*scale/rows.length,images=[];
  for(const [a,b] of cuts){
    const top=Math.round(a*ratio),part=surface(s.w,Math.round(b*ratio)-top);
    try{
      await p.render({canvasContext:part.getContext("2d"),viewport:p.getViewport({scale,offsetY:-top}),background:"#fff"}).promise;
      images.push(...placeImage(part,[0,0,part.width,part.height],{...s,mode:"fit",pad:true}));
    }finally{part.width=part.height=1}
  }
  return {images,wide:false,rotation:p.rotate};
}
// One PDF page to one or more page canvases.
async function pdfRender(doc,n,o){
  const s=pdfScreen(o),p=await doc.getPage(n);
  // PDF.js incorporates the PDF page's /Rotate in this viewport. Do not
  // rotate the embedded XObject independently, even when it is a JPEG.
  const base=p.getViewport({scale:1});
  const nativeWide=base.width>base.height;
  if(base.height/base.width>=TALL*s.h/s.w){
    try{return await pdfTall(p,base,s)}finally{p.cleanup()}
  }
  const span=nativeWide||o.trim ? (o.mode==="split"?2*s.w:s.h) : s.w;
  const scale=Math.min(span/base.width,2*s.h/base.height,Math.sqrt(10000000/(base.width*base.height)));
  const viewport=p.getViewport({scale});
  const src=surface(Math.ceil(viewport.width-1e-6),Math.ceil(viewport.height-1e-6));
  try{
    await p.render({canvasContext:src.getContext("2d",{willReadFrequently:o.trim}),viewport,background:"#fff"}).promise;
    const box=o.trim?pdfBounds(src):[0,0,src.width,src.height];
    return {images:placeImage(src,box,s),wide:box[2]>box[3],rotation:p.rotate};
  }finally{src.width=src.height=1;p.cleanup()}
}
// Every page of a PDF as Kindle pages.
async function pdfPages(doc,o,signal,report){
  const pages=[];
  let bytes=0;
  for(let i=1;i<=doc.numPages;i++){
    signal.throwIfAborted();
    report("Rendering page "+i+" of "+doc.numPages);
    const {images}=await pdfRender(doc,i,o);
    for(const c of images){
      const blob=await jpeg(c);
      pages.push({blob,w:c.width,h:c.height});c.width=c.height=1;
      bytes+=blob.size;
      if(bytes>200000000)throw Error("Above 200 MB. Select a smaller page size or use a shorter PDF.");
    }
  }
  return pages;
}
