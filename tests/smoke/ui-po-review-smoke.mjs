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
  const draft=before.state.orders.find(o=>o.status==='draft');
  if(!draft)throw Error('No draft to review');
  await click('Purchase Order');await delay(1800);
  await evalJS('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Review draft");if(!b)throw Error("review missing");b.focus();b.click()})()');
  const dialog='dialog[aria-labelledby="create-po-title"]';
  await waitFor('!!document.querySelector('+JSON.stringify(dialog+'[open]')+')');
  const get=expr=>evalJS('(()=>{const d=document.querySelector('+JSON.stringify(dialog)+');return '+expr+'})()');
  for(const [w,h] of [[1440,900],[768,1024],[360,800]]){
    await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(120);
    const metrics=await get('({width:d.getBoundingClientRect().width,left:d.getBoundingClientRect().left,right:d.getBoundingClientRect().right,height:d.getBoundingClientRect().height,footer:[...d.querySelectorAll("button")].find(b=>b.textContent.includes("Tandai PO Terkirim")).getBoundingClientRect().bottom,viewport:innerHeight,table:d.querySelector("table").getBoundingClientRect().width,outer:d.scrollWidth,client:d.clientWidth})');
    if(metrics.left<0||metrics.right>w+1||metrics.footer>h+1||metrics.outer>metrics.client+1)throw Error('Layout '+w+' '+JSON.stringify(metrics));
    if(w===1440&&metrics.width<1100)throw Error('Not a wide review');
    console.log('Review '+w+'px: '+JSON.stringify(metrics));
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await delay(100);
  const qty='input[aria-label^="Qty draft "]',price='input[aria-label^="Harga beli "]';
  const field=async(selector,value)=>{await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(100);};
  const initial=await get('({qty:d.querySelector('+JSON.stringify(qty)+').value,price:d.querySelector('+JSON.stringify(price)+').value,rows:d.querySelectorAll("tbody tr").length})');
  await field(qty,'3');await field(price,'1234');
  if(await get('d.querySelector('+JSON.stringify(qty)+').value')!=='3'||await get('d.querySelector('+JSON.stringify(price)+').value')!=='1234')throw Error('Edit failed');
  await evalJS('(()=>{const b=[...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent.trim()==="Tambah barang");b.focus();b.click()})()');
  await waitFor('document.querySelectorAll("dialog[open]").length===2');
  const picker='dialog[aria-labelledby="po-picker-title"]';
  await waitFor('!!document.querySelector('+JSON.stringify(picker+'[open]')+')');
  await evalJS('(()=>{const d=document.querySelector('+JSON.stringify(picker)+');const b=[...d.querySelectorAll("button")].find(b=>b.textContent.trim()==="Tambah");if(!b)throw Error("No additional item");b.click()})()');
  await delay(150);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitFor('document.querySelectorAll("dialog[open]").length===1');
  if(await get('d.querySelectorAll("tbody tr").length')!==initial.rows+1)throw Error('Item not added');
  if(await get('d.querySelector('+JSON.stringify(price)+').value')!=='1234')throw Error('Price lost');
  if(await evalJS('document.activeElement.textContent.trim()')!=='Tambah barang')throw Error('Picker focus not restored');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitFor('document.querySelectorAll("dialog[open]").length===0');
  if(JSON.stringify(before)!==JSON.stringify(await evalJS('fetch("/api/workspace").then(r=>r.json())')))throw Error('Draft mutated without save');
  console.log('Review edits, add item, Escape and focus restoration, unchanged database: PASS');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
