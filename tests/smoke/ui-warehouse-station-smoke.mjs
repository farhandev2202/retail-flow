import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const profile=await mkdtemp(join(tmpdir(),'tester-chrome-'));
const chrome=spawn(process.env.CHROME_PATH??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let ws;
try {
  let port;
  for(let i=0;i<80;i++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await delay(150)}}
  if(!port)throw Error('Chrome debug port unavailable');
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
  let seq=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}};
  const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  const evalJS=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
  const waitFor=async expression=>{for(let i=0;i<60;i++){if(await evalJS(expression))return;await delay(100)}throw Error('Timeout: '+expression)};
  const click=async label=>{const ok=await evalJS('(()=>{const el=[...document.querySelectorAll("button")].find(b=>b.textContent.trim().includes('+JSON.stringify(label)+'));if(!el)return false;el.click();return true})()');if(!ok)throw Error('Button missing: '+label);await delay(250)};
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:process.env.TESTER_UI_URL??'http://localhost:5174/'});
  await waitFor('document.body.innerText.includes("Masuk terminal gudang")');
  const key=(await readFile(process.env.STATION_TEST_KEY_FILE,'utf8')).trim();
  const base=process.env.TESTER_UI_URL;
  if(new URL(base).port!=='5176')throw Error('Isolated station required');
  const request=async()=>{const r=await fetch(new URL('/api/warehouse/queue',base),{headers:{Authorization:'Bearer '+key}});if(!r.ok)throw Error('Queue failed');return r.json();};
  const before=await request();
  const field=async(sel,v)=>{await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(100);};
  await field('input[aria-label="Kunci akses gudang"]',key);
  await click('Masuk');await waitFor('document.body.innerText.includes("Antrean penerimaan")');
  if(await evalJS('document.body.innerText.includes("Input faktur")||document.body.innerText.includes("Faktur belum lengkap")'))throw Error('Finance UI leaked');
  const po=before.orders.find(o=>o.items.some(i=>i.receivingUnits?.some(u=>u.factor===1&&u.barcode)&&i.orderedQty>=3));
  const item=po.items.find(i=>i.receivingUnits?.some(u=>u.factor===1&&u.barcode)&&i.orderedQty>=3);
  await field('input[aria-label="Cari PO penerimaan"]',po.poNumber);await click('Mulai Pengecekan Ulang');
  const scan='input[aria-label="Scan barcode atau SKU"]';
  await waitFor('!!document.querySelector('+JSON.stringify(scan)+')');
  const fullscreen=await evalJS('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent==="Layar penuh");const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...fullscreen,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...fullscreen,button:'left',clickCount:1});await delay(300);
  await waitFor('document.body.innerText.includes("Keluar layar penuh")');
  if(!await evalJS('!!document.querySelector(".warehouse-station-full")'))throw Error('Fullscreen focus mode missing');
  console.log('Native fullscreen supported in test browser: '+await evalJS('!!document.fullscreenElement'));
  const scanCode=async code=>{await field(scan,code);await evalJS('document.querySelector('+JSON.stringify(scan)+').focus()');await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await delay(120);};
  const focus=()=>evalJS('({tone:document.querySelector(".warehouse-focus").dataset.tone,name:document.querySelector(".warehouse-focus-name").textContent,counts:[...document.querySelectorAll(".warehouse-focus-metrics strong")].map(e=>Number(e.textContent))})');
  await scanCode(item.receivingUnits.find(u=>u.factor===1).barcode);await scanCode(item.receivingUnits.find(u=>u.factor===1).barcode);
  let f=await focus();if(f.name!==item.name||f.counts[1]!==2)throw Error('Scan focus wrong '+JSON.stringify(f));
  await scanCode('NOT-IN-PO');f=await focus();if(f.tone!=='error'||f.counts[1]!==2)throw Error('Rejected scan wrong');
  await click('Keluar layar penuh');
  const good='input[aria-label='+JSON.stringify('Qty baik '+item.name)+']',bad='input[aria-label='+JSON.stringify('Qty rusak '+item.name)+']';
  await field(good,'1');await field(bad,'1');f=await focus();if(f.counts[1]!==1||f.counts[2]!==1)throw Error('Manual quantity wrong');
  for(const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844]]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(100);
    if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Overflow '+width);
    console.log('Station viewport '+width+': PASS');
  }
  await field('input[aria-label="Nama petugas pemeriksa"]','Uji Terminal');
  await field('input[aria-label="Nomor surat jalan supplier"]','STATION-UI-'+Date.now());
  await call('Page.enable');ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Page.javascriptDialogOpening')void call('Page.handleJavaScriptDialog',{accept:true});});
  await click('Sahkan Penerimaan');await waitFor('document.body.innerText.includes("Penerimaan berhasil tersimpan")');
  const after=await request();if(after.revision!==before.revision+1)throw Error('Receipt revision wrong');
  const line=after.orders.find(o=>o.id===po.id).items.find(i=>i.productId===item.productId);
  if(line.receivedGoodQty!==1||line.damagedQty!==1)throw Error('Receipt quantity wrong');
  console.log('Fullscreen focus mode, scan colors, manual quantities, isolated receipt persisted: PASS');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
