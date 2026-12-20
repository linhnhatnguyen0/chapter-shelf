const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const {resolve,sep}=require("node:path");

(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const ui=await browser.newPage(),reader=await browser.newPage();
    const errors=[];
    ui.on("pageerror",e=>errors.push(e.message));
    await ui.route("https://shelf.test/**",route=>{
      const path=resolve("extension","."+new URL(route.request().url()).pathname);
      if(!path.startsWith(resolve("extension")+sep))return route.abort();
      return route.fulfill({path,...(path.endsWith(".mjs")?{contentType:"text/javascript"}:{})});
    });
    const vn="https://truyenvn.my/truyen-tranh/kagurabachi",qq="https://truyenqq.com.vn/one-piece";
    const extras="1194-1 1192-1 1191-1 1190-1 1189-1 1188-1 1187-1 1186-1 1185-1 1184-5 1184-1 1183-1 1182-5 1182-1 1181-5 1181-3 1181-2 1181-1 1180-5 1180-2 1180-1 1179-2 1179-1 1178-2 1178-1 1177-1 1176-1 1175-5 1174-5 1173-5 1173-1 1171-5 1169-5 1165-1 1138-1 1085-1 1000-1 912.5 906.1 806.5 802-1 799.5 794.5 655-1 640-5 5-5".split(" ");
    await reader.route("**/*",route=>{
      const url=route.request().url();
      if(process.env.LIVE_TRUYENVN&&url.startsWith("https://truyenvn.my/"))return route.continue();
      if(url!==qq&&url!==vn)return route.abort();
      const nums=Array.from({length:url===qq?1202:143},(_,i)=>String(i+1)).filter(n=>!["1186","1188"].includes(n));
      nums.push(...(url===qq?extras:"112-5 92-5 92-1 58-5 58-1 8-5 7-5".split(" ").flatMap(n=>[n,n.replace("-",".")])));
      const links=nums.reverse().map((n,i)=>'<li class="wp-manga-chapter"><a '+(i<100?'class="chapter-name"':'')+' href=" '+url+'/chapter-'+n+'">Chapter '+(n==="92"?"ter ":"")+n.replace("-",".")+'</a></li>').join("");
      route.fulfill({contentType:"text/html",body:'<h1>Test</h1><a href="'+url+'/chapter-1">First</a><template>'+links+'<a href="/other/chapter-9999">Chapter 9999</a></template><script>setTimeout(()=>document.body.append(document.querySelector("template").content),1500)</script>'});
    });
    await ui.exposeFunction("openSeries",async url=>{await reader.goto(url,{waitUntil:"domcontentloaded"});return {id:1,url,status:"complete"}});
    await ui.exposeFunction("snapshot",async src=>[{result:await reader.evaluate("("+src+")()")}]);
    await ui.addInitScript(()=>{
      let tab;
      Object.assign(window.chrome,{
        runtime:{getURL:path=>new URL(path,location.href).href},
        permissions:{request:async()=>true},
        tabs:{create:async({url})=>tab=await window.openSeries(url),get:async()=>tab,remove:async()=>{}},
        scripting:{executeScript:({func})=>window.snapshot(func.toString())}
      });
    });
    await ui.goto("https://shelf.test/index.html");
    for(const [url,total,selected] of [[vn,150],[qq,1246],[vn+"/chapter-112.5",150,"112.5"],[qq+"/chapter-1194-1",1246,"1194.1"]]){
      await ui.locator("#link").fill(url);
      await ui.locator("#scan").click();
      await ui.waitForSelector("#books .grid label",{timeout:55000});
      const rows=await ui.locator("#books .grid label").evaluateAll(ls=>ls.map(l=>[l.textContent,l.title,l.firstChild.checked]));
      assert.equal(rows.length,total);
      assert(rows.every(([n],i)=>!i||+n>+rows[i-1][0]));
      assert.deepEqual(rows.filter(r=>r[2]),selected?[[selected,url,true]]:[]);
      if(url.startsWith(qq))assert.deepEqual(rows.map(r=>r[0]).filter(n=>+n>=1186&&+n<=1188.1),["1186.1","1187","1187.1","1188.1"]);
      console.log(url,rows.length,"OK");
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
