"use strict";
const encode = s => new TextEncoder().encode(s);
const numbered = n => String(n).padStart(4,"0");

// Store already-compressed JPEG/PNG/WebP bytes without transcoding.
const crcTable = Uint32Array.from({length:256}, (_,c) => {
  for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0);
  return c;
});
async function archive(files,signal) {
  const local=[], central=[];
  let offset=0, size=0;
  function header(bytes,fields) {
    const view=new DataView(new ArrayBuffer(bytes));
    for(const [pos,val,bits] of fields) {
      if(bits===32) view.setUint32(pos,val,true);
      else view.setUint16(pos,val,true);
    }
    return view.buffer;
  }
  for(const [i,f] of files.entries()){
    signal.throwIfAborted();
    const name=encode(f.entry??((f.colorsoft?String(i+1).padStart(Math.max(3,String(files.length).length),"0"):numbered(i+1))+"."+f.ext)), n=f.blob.size;
    let crc=-1;
    for(const b of new Uint8Array(await f.blob.arrayBuffer())) crc=(crc>>>8)^crcTable[(crc^b)&255];
    crc=~crc;
    const date=new Date(), dos=((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
    const common=[[4,20],[12,dos],[14,crc,32],[18,n,32],[22,n,32],[26,name.length]];
    local.push(header(30,[[0,0x04034b50,32],...common]),name,f.blob);
    central.push(header(46,[[0,0x02014b50,32],[4,20],...common.map(([p,v,b])=>[p+2,v,b]),[42,offset,32]]),name);
    offset+=30+name.length+n;
    size+=46+name.length;
  }
  if(offset+size>=2**32 || files.length>=65535) throw Error("Chapter exceeds ZIP limits.");
  const end=header(22,[[0,0x06054b50,32],[8,files.length],[10,files.length],[12,size,32],[16,offset,32]]);
  return new Blob([...local,...central,end],{type:"application/zip"});
}

// PDF image objects retain the JPEG stream. All structural tokens are ASCII.
function pdfFile(pages,width,height,title){
  const blocks=[], offsets=[0];
  let length=0;
  function add(data){
    const piece=typeof data==="string"?encode(data):data;
    length+=piece.size??piece.length;
    blocks.push(piece);
  }
  function obj(id,...body){
    offsets[id]=length;add(id+" 0 obj\n");body.forEach(add);add("\nendobj\n");
  }
  add("%PDF-1.4\n%binary\n");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(3+3*i)+" 0 R").join(" ")+"] >>");
  pages.forEach(({blob,w,h},i)=>{
    const id=3+3*i, scale=Math.min(width/w,height/h);
    const x=w*scale,y=h*scale;
    const matrix=[x,0,0,y,(width-x)/2,(height-y)/2].map(n=>n.toFixed(4)).join(" ");
    const draw="q "+matrix+" cm /Art Do Q\n";
    obj(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+width+" "+height+"] /Resources << /XObject << /Art "+(id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>");
    obj(id+1,"<< /Type /XObject /Subtype /Image /Width "+w+" /Height "+h+" /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length "+blob.size+" >>\nstream\n",blob,"\nendstream");
    obj(id+2,"<< /Length "+draw.length+" >>\nstream\n",draw,"endstream");
  });
  const info=offsets.length;
  obj(info,"<< /Title ("+title.replace(/[^a-zA-Z0-9 -]/g,"")+") >>");
  const xref=length;
  add("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
  offsets.slice(1).forEach(n=>add(String(n).padStart(10,"0")+" 00000 n \n"));
  add("trailer\n<< /Size "+offsets.length+" /Root 1 0 R /Info "+info+" 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
  return new Blob(blocks,{type:"application/pdf"});
}

// Port of convert.py: estimate detail per row, condense gaps, then optimize
// page breaks over the whole run of strips sharing the same width.
async function analyze(file,w,rows,signal){
  const bitmap=await createImageBitmap(file.blob);
  try{
    const h=Math.round(bitmap.height*w/bitmap.width);
    const canvas=new OffscreenCanvas(w,512),ctx=canvas.getContext("2d",{willReadFrequently:true});
    for(let top=0;top<h;top+=512){
      signal.throwIfAborted();
      const count=Math.min(512,h-top);
      ctx.fillStyle="white";ctx.fillRect(0,0,w,512);
      ctx.drawImage(bitmap,0,-top,w,h);
      const data=ctx.getImageData(0,0,w,count).data;
      for(let y=0;y<count;y++){
        let lo=255,hi=0,sum=0,sq=0,edges=0,last=0,light=0,dark=0;
        for(let x=0,k=y*w*4;x<w;x++,k+=4){
          const g=(77*data[k]+150*data[k+1]+29*data[k+2])>>8;
          if(g>237)light++;if(g<18)dark++;
          if(x && Math.abs(last-g)>40) edges++;
          last=g;lo=Math.min(lo,g);hi=Math.max(hi,g);sum+=g;sq+=g*g;
        }
        const cost=Math.min(1,Math.sqrt(Math.max(0,sq/w-(sum/w)**2))/12)+Math.min(4,edges/8);
        rows.push({file,y:top+y,h,cost,fill:1-Math.max(light,dark)/w,edges,gap:lo>246?1:hi<9?-1:0});
      }
    }
  }finally{bitmap.close()}
}
// Content about twice the screen height or more would shrink to half size on one
// page, so it is cut into screen-sized pieces: two halves, or more when taller.
// Returns [start,end] row ranges. Each cut moves to the quietest rows near the
// even split; when none is quiet, the pieces overlap so no line of text is lost.
const TALL=1.8;
function tallCuts(rows,w,target){
  const n=rows.length,height=n/target;
  if(height<TALL)return [[0,n]];
  const count=Math.max(2,Math.ceil(height-.25)),radius=Math.max(1,Math.round(w*.009));
  const reach=Math.round(target*.14),overlap=Math.round(target*.05),out=[];
  let start=0;
  for(let i=1;i<count;i++){
    const ideal=Math.round(n*i/count);
    let at=ideal,best=Infinity,detail=0;
    for(let y=ideal-reach;y<=ideal+reach;y+=2){
      let cost=0;
      for(let k=y-radius;k<=y+radius;k++)cost+=(rows[k]?.cost||0)/(2*radius+1);
      const score=cost+.1*Math.abs(y-ideal)/reach;
      if(score<best){best=score;at=y;detail=cost}
    }
    const extra=detail>.15?overlap:0;
    out.push([start,Math.min(n,at+extra)]);
    start=Math.max(0,at-extra);
  }
  out.push([start,n]);
  return out;
}
const cutTall=(pages,w,target)=>pages.flatMap(rows=>tallCuts(rows,w,target).map(([a,b])=>rows.slice(a,b)));
function layout(raw,w,target,mode){
  if(mode==="original")return cutTall([raw],w,target);
  const panels=mode==="panels";
  const rows=[],pad=Math.max(1,Math.round(.048*w));
  for(let i=0;i<raw.length;){
    let j=i+1;
    if(raw[i].gap) while(j<raw.length && raw[i].gap===raw[j].gap)j++;
    for(let k=i;k<j;k++) if(k<i+pad || k>=j-pad) rows.push(raw[k]);
    i=j;
  }
  const n=rows.length,step=Math.max(1,Math.floor(target/200)),m=Math.ceil(n/step);
  if(n<=target)return [rows];
  const costs=new Float64Array(m+1),prev=new Int32Array(m+1),best=new Float64Array(m+1);
  const radius=Math.max(1,Math.round(w*.009)), pos=i=>Math.min(n,i*step);
  for(let j=1;j<=m;j++){
    const end=pos(j);
    if(j<m) for(let k=end-radius;k<=end+radius;k++)costs[j]+=(rows[k]?.cost||0)/(2*radius+1);
    // A real gutter beats a low-detail band inside a panel. Look for
    // almost-clear borders too, e.g. a shoe protruding into a white gap.
    if(panels && j<m){
      const row=rows[end];
      const blank=costs[j]<.025 && row.gap;
      const sparse=row.fill<.19 && row.edges<=14 && costs[j]<2.8;
      if(blank)costs[j]=0;
      else if(sparse){
        const edge=Math.min(row.y,row.h-row.y)<w*.045;
        costs[j]=(edge ? .45 : 1.75)+row.fill*2+costs[j]*.18;
      }
      else costs[j]=2+costs[j]+Math.min(1,row.fill*2);
    }
    let min=Infinity;
    for(let i=j-1;i>=0 && end-pos(i)<=(panels?1.80:1.30)*target;i--){
      const h=(end-pos(i))/target;
      const score=best[i]+1+((h-.95)/(panels ? .54 : .4))**2+
        Math.max(0,(h-1)/(panels ? .36 : .185))**2+Math.max(0,(.48-h)/(panels ? .20 : .13))**2;
      if(score<min){prev[j]=i;min=score}
    }
    best[j]=min+8*costs[j];
  }
  const overlap=Math.round(target*(panels ? .09 : .06)),pages=[];
  for(let j=m;j>0;j=prev[j]){
    const i=prev[j];
    let a=pos(i),b=pos(j);
    if(costs[i]>.15)a=Math.max(0,a-overlap);
    if(costs[j]>.15)b=Math.min(n,b+overlap);
    // Keep the overlap from adding a clipped line of the next caption.
    if(panels){
      for(let y=pos(j);y<b;y++){
        if(rows[y].edges>24){b=Math.max(pos(j),y-5);break}
      }
      for(let y=pos(i)-1;y>=a;y--){
        if(rows[y].edges>24){a=Math.min(pos(i),y+5);break}
      }
    }
    pages.push(rows.slice(a,b));
  }
  return cutTall(pages.reverse(),w,target);
}
// A drawing surface: a page canvas where there is a document, else an OffscreenCanvas.
function surface(w,h){
  w=Math.max(1,Math.round(w));h=Math.max(1,Math.round(h));
  if(typeof document==="undefined")return new OffscreenCanvas(w,h);
  const c=document.createElement("canvas");c.width=w;c.height=h;return c;
}
async function jpeg(c){
  const blob=c.convertToBlob?await c.convertToBlob({type:"image/jpeg",quality:.94}):
    await new Promise(resolve=>c.toBlob(resolve,"image/jpeg",.94));
  if(!blob||blob.type!=="image/jpeg")throw Error("JPEG encoding failed.");
  return blob;
}
// Places one image (or the [x,y,w,h] part of it) on Kindle pages of o.w by o.h.
// Portrait images are scaled to fit. Wide images follow the landscape setting:
// keep (a landscape page), fit (white above and below), cw/ccw (turned into
// portrait) or split (two pages, ordered by reading direction).
function placeImage(src,[x,y,w,h],o){
  const wide=w>h,mode=wide?o.mode:"keep";
  const chunks=mode==="split"?[[x,Math.floor(w/2)],[x+Math.floor(w/2),Math.ceil(w/2)]]:[[x,w]];
  if(o.dir==="rtl")chunks.reverse();
  return chunks.map(([sx,sw])=>{
    const turn=mode==="cw"||mode==="ccw";
    const dw=turn?h:sw,dh=turn?sw:h;
    const landscape=wide && mode==="keep";
    const maxW=landscape?o.h:o.w,maxH=landscape?o.w:o.h;
    const ratio=Math.min(maxW/dw,maxH/dh);
    const aw=Math.round(dw*ratio),ah=Math.round(dh*ratio);
    const out=mode==="fit"||o.pad&&!landscape?surface(o.w,o.h):surface(aw,ah);
    const ctx=out.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,out.width,out.height);
    ctx.imageSmoothingQuality="high";
    ctx.translate(out.width/2,out.height/2);
    if(turn)ctx.rotate((mode==="cw"?1:-1)*Math.PI/2);
    if(o.gray)ctx.filter="grayscale(1)";
    const a=turn?ah:aw,b=turn?aw:ah;
    ctx.drawImage(src,sx,y,sw,h,-a/2,-b/2,a,b);
    return out;
  });
}

// out "pdf" returns a PDF. out "pages" returns full-screen JPEG pages for a
// Kindle image ZIP or EPUB: each page is centred on white at exactly the
// chosen screen size, and every landscape image gets a page of its own, placed
// by wide.mode (see placeImage; "fit" when not given) and wide.dir.
async function makePDF(files,size,color,title,signal,report,mode="panels",out="pdf",wide={}){
  const [width,height]=size.split("x").map(Number), pages=[], padded=out==="pages";
  const landscape=f=>f.height && f.width>f.height;
  let bitmap,current;
  try{
    for(let i=0;i<files.length;){
      const source=files[i].width,w=Math.min(width,source),raw=[];
      const single=padded && landscape(files[i]);
      if(single){
        signal.throwIfAborted();
        report("Rendering page "+(pages.length+1));
        const bm=await createImageBitmap(files[i++].blob);
        try{
          for(const c of placeImage(bm,[0,0,bm.width,bm.height],{w:width,h:height,mode:wide.mode||"fit",dir:wide.dir||"ltr",gray:!color})){
            pages.push({blob:await jpeg(c),w:c.width,h:c.height,ext:"jpg",colorsoft:true});
          }
        }finally{bm.close()}
        continue;
      }
      while(i<files.length && files[i].width===source && (!padded || single || !landscape(files[i]))){
        signal.throwIfAborted();
        report("Analyzing strip "+(i+1)+" of "+files.length);
        await analyze(files[i++],w,raw,signal);
        if(single||mode==="original")break;
      }
      for(const rows of layout(raw,w,Math.round(w*height/width),single?"original":mode)){
        signal.throwIfAborted();
        report("Rendering page "+(pages.length+1));
        const canvas=new OffscreenCanvas(w,rows.length),ctx=canvas.getContext("2d");
        ctx.fillStyle="white";ctx.fillRect(0,0,w,rows.length);
        if(!color)ctx.filter="grayscale(1)";
        for(let y=0;y<rows.length;){
          const r=rows[y];
          let end=y+1;
          while(end<rows.length && rows[end].file===r.file && rows[end].y===r.y+end-y)end++;
          if(current!==r.file){
            bitmap?.close();current=r.file;bitmap=await createImageBitmap(current.blob);
          }
          const ratio=bitmap.height/r.h;
          ctx.drawImage(bitmap,0,r.y*ratio,bitmap.width,(end-y)*ratio,0,y,w,end-y);
          y=end;
        }
        let output=canvas;
        if(padded){
          output=new OffscreenCanvas(width,height);
          const c=output.getContext("2d"),scale=Math.min(width/w,height/rows.length);
          const dw=Math.round(w*scale),dh=Math.round(rows.length*scale);
          c.fillStyle="#fff";c.fillRect(0,0,width,height);
          c.imageSmoothingQuality="high";
          c.drawImage(canvas,Math.floor((width-dw)/2),Math.floor((height-dh)/2),dw,dh);
        }
        const blob=await output.convertToBlob({type:"image/jpeg",quality:.94});
        if(blob.type!=="image/jpeg")throw Error("JPEG encoding failed.");
        pages.push(padded?{blob,w:width,h:height,ext:"jpg",colorsoft:true}:{blob,w,h:rows.length});
      }
    }
  }finally{bitmap?.close()}
  if(!pages.length)throw Error("No pages to save.");
  if(padded)return pages;
  return pdfFile(pages,width*.24,height*.24,title);
}

// Fixed-layout EPUB 3 shared by the PDF converter and chapter downloads.
const esc=s=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function buildBook(pages,title,opt,signal){
  const entries=[];
  const add=(entry,value)=>entries.push({entry,blob:value instanceof Blob?value:new Blob([value])});
  // OCF requires mimetype to be stored first, with no compression or extras.
  add("mimetype","application/epub+zip");
  add("META-INF/container.xml",'<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="Book/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const lang=opt.lang,t=esc(title),uid="urn:uuid:"+crypto.randomUUID();
  const head='<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="'+lang+'" lang="'+lang+'"><head>';
  const items=[],spine=[],nav=[];
  pages.forEach(({blob,w,h},i)=>{
    const id="p"+numbered(i+1),name=id+".xhtml",img=id+".jpg",label="Page "+(i+1);
    add("Book/"+img,blob);
    add("Book/"+name,head+'<title>'+label+'</title><meta name="viewport" content="width='+w+', height='+h+'"/><style>html,body{padding:0;margin:0;width:100%;height:100%}img{display:block;width:100%;height:100%;object-fit:contain}</style></head><body><img src="'+img+'" width="'+w+'" height="'+h+'" alt="'+label+'"/></body></html>');
    items.push('<item id="'+id+'" href="'+name+'" media-type="application/xhtml+xml"/><item id="i'+id+'" href="'+img+'" media-type="image/jpeg"'+(i===0&&!opt.cover?' properties="cover-image"':'')+'/>');
    spine.push('<itemref idref="'+id+'"/>');
    nav.push('<li><a href="'+name+'">'+(i+1)+'</a></li>');
  });
  // A series cover is not a page: readers show it in the library only.
  if(opt.cover){
    add("Book/cover.jpg",opt.cover.blob);
    items.push('<item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>');
  }
  // opt.toc: [{title,index}] marks where each chapter starts in a combined book.
  const toc=(opt.toc?.length?opt.toc:[{title,index:0}]).map(c=>'<li><a href="p'+numbered(c.index+1)+'.xhtml">'+esc(c.title)+'</a></li>').join('');
  add("Book/nav.xhtml",head+'<title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>'+toc+'</ol></nav><nav epub:type="page-list" hidden="hidden"><h2>Pages</h2><ol>'+nav.join('')+'</ol></nav></body></html>');
  const stamp=new Date().toISOString().slice(0,19)+"Z";
  add("Book/package.opf",'<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">'+uid+'</dc:identifier><dc:title>'+t+'</dc:title><dc:language>'+lang+'</dc:language><meta property="dcterms:modified">'+stamp+'</meta><meta property="rendition:layout">pre-paginated</meta><meta property="rendition:orientation">auto</meta><meta property="rendition:spread">none</meta></metadata><manifest><item id="toc" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>'+items.join('')+'</manifest><spine page-progression-direction="'+opt.dir+'">'+spine.join('')+'</spine></package>');
  return archive(entries,signal).then(b=>b.slice(0,b.size,"application/epub+zip"));
}
