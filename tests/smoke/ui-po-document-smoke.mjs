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
  await click('Purchase Order');await waitFor('document.body?.innerText.includes("Daftar Purchase Order")');
  const picks=[before.state.orders.find(o=>o.status==='draft'),before.state.orders.find(o=>o.status==='sent')];
  if(picks.some(o=>!o))throw Error('Draft and final fixtures required');
  const draftNumber=o=>{let h=14695981039346656037n;for(const c of o.id)h=BigInt.asUintN(64,(h^BigInt(c.codePointAt(0)))*1099511628211n);return 'DRAFT/'+(h&0xffffffffffn).toString(16).toUpperCase().padStart(10,'0');};
  for(const po of picks){
   const number=po.status==='draft'?draftNumber(po):po.poNumber;
   await evalJS('(()=>{const e=[...document.querySelectorAll("button")].find(b=>b.textContent.includes('+JSON.stringify(number)+'));if(!e)throw Error("PO row missing");e.click()})()');
   await waitFor('!!document.querySelector("dialog[open]")');
   await click('Siapkan PDF');
   await waitFor('!!document.querySelector("a[download]")');
   const file=await evalJS('(()=>{const a=document.querySelector("a[download]");return {name:a.download,url:a.href,wa:[...document.querySelectorAll("dialog[open] a")].find(a=>a.textContent.includes("WhatsApp"))?.href}})()');
   if(file.name!==number.replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf')throw Error('Bad filename '+file.name);
   if(!file.wa?.startsWith('https://wa.me/?text=')||!decodeURIComponent(file.wa).includes(number))throw Error('WhatsApp mismatch');
   const magic=await evalJS('fetch('+JSON.stringify(file.url)+').then(r=>r.blob()).then(async b=>({type:b.type,magic:new TextDecoder().decode((await b.arrayBuffer()).slice(0,5)),size:b.size}))');
   if(magic.type!=='application/pdf'||magic.magic!=='%PDF-'||magic.size<1000)throw Error('Bad PDF');
   for(const [width,height] of [[1440,900],[768,1024],[390,844],[360,800]]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(80);
    if(await evalJS('document.documentElement.scrollWidth>innerWidth+1||[...document.querySelectorAll("dialog[open]")].some(d=>d.scrollWidth>d.clientWidth+1)'))throw Error('Document action overflow '+width);
   }
   await evalJS('document.querySelector('+JSON.stringify('button[aria-label="Tutup detail"]')+').click()');
   await waitFor('!document.querySelector("dialog[open]")');console.log(number+' PDF, download filename, WhatsApp text and responsive UI: PASS');
  }
  if(JSON.stringify(before)!==JSON.stringify(await evalJS('fetch("/api/workspace").then(r=>r.json())')))throw Error('Unexpected workspace write');
  console.log('Operational DB unchanged; no WhatsApp message sent');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
