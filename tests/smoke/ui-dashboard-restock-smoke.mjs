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
  const waitFor=async expression=>{for(let i=0;i<300;i++){if(await evalJS(expression))return;await delay(100)}throw Error('Timeout: '+expression)};
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:process.env.TESTER_UI_URL??'http://localhost:5174/'});
  await waitFor('document.body?.innerText.includes("Ringkasan Operasional")');
  await waitFor('document.body?.innerText.includes("SQLite lokal")');
  if(new URL(process.env.TESTER_UI_URL??'').port!=='5174')throw Error('Isolated preview required');
  const section=JSON.stringify('[aria-label="Barang Perlu Restock"]');
  const nav=JSON.stringify('[aria-label="Halaman barang restock"]');
  await waitFor('!!document.querySelector('+nav+')');
  const snapshot=()=>evalJS('(()=>{const s=document.querySelector('+section+'),n=document.querySelector('+nav+'),b=n.querySelectorAll("button");return {items:[...s.querySelectorAll("button")].filter(x=>x.textContent.includes("+ Pesan")).map(x=>x.parentElement.innerText),previous:b[0].disabled,next:b[1].disabled,label:n.innerText}})()');
  const first=await snapshot();
  if(first.items.length!==5||!first.previous||first.next||!first.label.includes("Halaman 1 /"))throw Error('Invalid first page: '+JSON.stringify(first));
  await evalJS('document.querySelector('+nav+').querySelectorAll("button")[1].click()');
  await waitFor('document.querySelector('+nav+').innerText.includes("Halaman 2 /")');
  const second=await snapshot();
  if(second.items.length!==5||second.previous||JSON.stringify(first.items)===JSON.stringify(second.items))throw Error('Invalid second page');
  await evalJS('document.querySelector('+nav+').querySelectorAll("button")[0].click()');
  await waitFor('document.querySelector('+nav+').innerText.includes("Halaman 1 /")');
  if(JSON.stringify((await snapshot()).items)!==JSON.stringify(first.items))throw Error('Back page mismatch');
  for(const [w,h] of [[1440,900],[1024,768],[768,1024],[390,844],[360,800]]){
   await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(120);
   if(await evalJS('document.documentElement.scrollWidth>innerWidth+1||document.querySelector('+nav+').scrollWidth>document.querySelector('+nav+').clientWidth+1'))throw Error('Overflow at '+w);
  }
  console.log('Restock pagination: '+first.label.replace(/\n/g,' | ')+'; five rows; next/back; five viewports PASS');
} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
