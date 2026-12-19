import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const temp=await mkdtemp(join(tmpdir(),'retailflow-minmax-ui-'));
process.env.TESTER_DATA_DIR=join(temp,'data');
const {localWorkspacePlugin}=await import('../../server/vite-workspace.ts');
const stock={code:'FIXTURE-001',name:'Barang Uji',barcode:'12345',supplierCode:'s',supplier:'Supplier Uji',unit:'PCS',buyUnit:'PCS',units:{PCS:1,PAK:20},shop:15,warehouse:30,stock:45,min:20,max:70,price:5000,sales:{7:70,30:300,90:900,365:3650},salesDays:{7:7,30:15,90:60,365:200},fractional:0,invalidSales:0,purchaseQty:420,purchaseDays:3,firstPurchase:'2026-10-01',lastPurchase:'2026-10-15',purchaseInterval:7,invalidPurchase:0,returnsSold:0,returnsBought:0,mutations:0,corrections:0};
let refreshes=0,writes=0,history=[],rejectNext=false;
const fixture={name:'test-minmax-fixture',enforce:'pre',configureServer(server){
 server.middlewares.use(async(req,res,next)=>{
  const pathname=req.url?.split('?')[0],reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
  if(pathname==='/api/retail/catalog')return reply(200,{products:[],skipped:[],at:'2026-12-18T00:00:00Z',total:0});
  if(pathname==='/api/retail/minmax')refreshes++;
  if(pathname==='/api/retail/minmax'||pathname==='/api/retail/minmax-cache')return reply(200,{asOf:'2026-12-08',latestSale:'2026-12-09',latestPurchase:'2026-12-08',at:'2026-12-18T00:00:00Z',coverage:{7:7,30:30,90:90,365:365},rows:[stock]});
  if(pathname!=='/api/retail/minmax-edit')return next();
  if(req.method==='GET')return reply(200,{enabled:true,history});
  if(req.method!=='POST')return reply(405,{error:'Method'});
  let body='';for await(const chunk of req)body+=chunk;const input=JSON.parse(body);
  if(rejectNext)return reply(409,{error:'Konflik versi Min/Max. Muat ulang riset.'});
  assert.equal(input.code,stock.code);assert.equal(input.unit,stock.unit);assert.equal(Number(input.expectedMin),stock.min);assert.equal(Number(input.expectedMax),stock.max);
  writes++;stock.min=Number(input.min);stock.max=Number(input.max);history=[{...input,id:writes,at:'2026-12-18T00:00:00Z',status:'applied'},...history];
  reply(200,{code:stock.code,unit:stock.unit,min:input.min,max:input.max});
 });
}};
const vite=await createServer({configFile:false,cacheDir:join(temp,'cache'),plugins:[fixture,react(),tailwindcss(),localWorkspacePlugin()],server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false}});
let chrome,ws;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try{
 await vite.listen();const address=vite.httpServer.address();assert.equal(typeof address,'object');
 const profile=join(temp,'chrome');
 chrome=spawn(process.env.CHROME_PATH??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let port;for(let i=0;i<80;i++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await delay(150);}}
 assert.ok(port);
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 let seq=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evalJS=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=async expression=>{for(let i=0;i<160;i++){if(await evalJS(expression))return;await delay(100);}throw Error('Timeout: '+expression);};
 const click=async label=>{const s=JSON.stringify(label);await wait('[...document.querySelectorAll("button")].some(b=>!b.disabled&&(b.textContent.trim()==='+s+'||b.getAttribute("aria-label")==='+s+'))');await evalJS('[...document.querySelectorAll("button")].find(b=>!b.disabled&&(b.textContent.trim()==='+s+'||b.getAttribute("aria-label")==='+s+')).click()');};
 const field=async(label,v)=>{const sel=JSON.stringify('[aria-label="'+label+'"]');await evalJS('(()=>{const e=document.querySelector('+sel+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');};
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:'http://127.0.0.1:'+address.port+'/'});
 await wait('document.body?.innerText.includes("SQLite lokal")');await click('Analisis Stok');
 await wait('!!document.querySelector(".stock-result-row")');assert.equal(refreshes,0);
 await click('Edit Min/Max Barang Uji');await wait('!!document.querySelector("dialog input:not(:disabled)")');
 assert.equal(await evalJS('[...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="Gunakan saran").disabled'),true);
 await click('Batal');assert.equal(writes,0);assert.equal(refreshes,0);
 await click('Perbarui riset');await wait('document.body.innerText.includes("Riset diperbarui")');assert.equal(refreshes,1);
 await wait('!!document.querySelector(".stock-result-row")');
 assert.equal(await evalJS('document.querySelector("table.stock-research-table thead").querySelectorAll("th").length'),6);
 await click('Edit Min/Max Barang Uji');
 await wait('!!document.querySelector("dialog[open]")');
 await field('Min stok baru','75');await delay(100);
 assert.equal(await evalJS('[...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="Tinjau perubahan").disabled'),true);
 await click('Gunakan saran');await click('Tinjau perubahan');assert.equal(writes,0);
 await click('Batal');await wait('!document.querySelector("dialog[open]")');assert.equal(writes,0);
 await click('Edit Min/Max Barang Uji');await click('Gunakan saran');
 for(const [w,h] of [[1440,900],[1024,768],[768,1024],[390,844],[360,800]]){await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(120);assert.equal(await evalJS('document.documentElement.scrollWidth>innerWidth+1||document.querySelector("dialog").scrollWidth>document.querySelector("dialog").clientWidth+1'),false,'overflow at '+w);}
 await click('Tinjau perubahan');await click('Simpan ke MySQL');await wait('!document.querySelector("dialog[open]")');
 assert.equal(writes,1);assert.ok(await evalJS('document.querySelector(".stock-result-row").cells[3].innerText.includes("50 / 120")'));
 await click('Edit Min/Max Barang Uji');await wait('document.querySelector("dialog")?.innerText.includes("50 / 120")');await evalJS('[...document.querySelectorAll("dialog summary")].find(e=>e.textContent.includes("Riwayat perubahan")).click()');await wait('document.querySelector("dialog")?.innerText.includes("Berhasil")');
 await field('Max stok baru','130');await click('Tinjau perubahan');rejectNext=true;await click('Simpan ke MySQL');await wait('document.querySelector("dialog")?.innerText.includes("Konflik versi")');assert.equal(writes,1);
 console.log('UI PASS: six columns, one-SKU edit, invalid blocked, explicit review, cancel no write, use suggestion, row refreshed, history, stale conflict, five viewports.');
}finally{ws?.close();chrome?.kill();await vite.close();await delay(600);try{await rm(temp,{recursive:true,force:true});}catch{}}
