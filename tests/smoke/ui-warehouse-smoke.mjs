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
  await waitFor('document.body.innerText.includes("Ringkasan Operasional")');
  await waitFor('document.body?.innerText.includes("SQLite lokal")');
  const before=await evalJS('fetch("/api/workspace").then(r=>r.json())');
  const po=before.state.orders.find(o=>o.status==='sent'&&o.items.some(i=>i.receivingUnits?.some(u=>u.factor===1&&u.barcode)&&i.orderedQty>=3));
  if(!po)throw Error('Expected a sent PO with a scan fixture');
  const item=po.items.find(i=>i.receivingUnits?.some(u=>u.factor===1&&u.barcode)&&i.orderedQty>=3);
  const base=item.receivingUnits.find(u=>u.factor===1);
  await click('Penerimaan');
  await waitFor('!!document.querySelector("[aria-label=\\"Daftar PO menunggu penerimaan\\"]")');
  const find='input[aria-label="Cari PO penerimaan"]';
  await evalJS('document.querySelector('+JSON.stringify(find)+').focus()');await call('Input.insertText',{text:po.poNumber});
  await waitFor('document.querySelectorAll("[aria-label=\\"Daftar PO menunggu penerimaan\\"] tbody tr").length===1');
  await click('Mulai Pengecekan Ulang');
  const scan='input[aria-label="Scan barcode atau SKU"]',good='input[aria-label='+JSON.stringify('Qty baik '+item.name)+']',bad='input[aria-label='+JSON.stringify('Qty rusak '+item.name)+']';
  await waitFor('!!document.querySelector('+JSON.stringify(scan)+')');
  if(!await evalJS('document.activeElement===document.querySelector('+JSON.stringify(scan)+')'))throw Error('Scanner focus missing');
  const field=async(sel,value)=>{await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(80);};
  const key=async()=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await delay(80);};
  const value=sel=>evalJS('document.querySelector('+JSON.stringify(sel)+').value');
  for(let n=0;n<2;n++){await field(scan,base.barcode);await key();}
  if(await value(good)!=='2')throw Error('Scan count lost');
  await field(scan,'NOT-IN-PO');await key();
  if(await value(good)!=='2'||!await evalJS('document.body.innerText.includes("tidak ditemukan atau ambigu")'))throw Error('Invalid barcode accepted');
  await field(good,'1');await field(bad,'1');
  if(await value(good)!=='1'||await value(bad)!=='1')throw Error('Manual edit failed');
  for(const [w,h] of [[1440,900],[768,1024],[360,800]]){
    await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(150);
    if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Overflow at '+w);
    console.log('Receiving viewport '+w+': PASS');
  }
  await evalJS('document.querySelector("button[aria-label=\\"Kembali ke antrean\\"]").click()');
  await waitFor('!!document.querySelector("[aria-label=\\"Daftar PO menunggu penerimaan\\"]")');
  if(JSON.stringify(before)!==JSON.stringify(await evalJS('fetch("/api/workspace").then(r=>r.json())')))throw Error('Unexpected database change');
  console.log('Queue search, auto-focus, repeated barcode, rejected unknown barcode, manual good/damaged, unchanged workspace: PASS');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
