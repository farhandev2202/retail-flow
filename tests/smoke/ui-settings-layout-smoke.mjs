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
  await waitFor('document.body?.innerText.includes("Ringkasan Operasional")');
  await waitFor('document.body?.innerText.includes("SQLite lokal")');
  const before=await evalJS('fetch("/api/workspace").then(r=>r.json())');
  await click('Pengaturan');
  await waitFor('!!document.querySelector(".settings-page")&&document.body?.innerText.includes("Backup otomatis")&&document.body?.innerText.includes("Backup terakhir")');
  const backupBefore=await evalJS('fetch("/api/workspace/backup-settings").then(r=>r.json())');
  for(const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844],[360,800]]){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(100);
   if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Settings overflow '+width);
  }
  const openDetail=async label=>{await evalJS('(()=>{const e=[...document.querySelectorAll("summary")].find(e=>e.textContent.includes('+JSON.stringify(label)+'));if(!e)throw Error("Missing summary");e.focus();e.click()})()');await delay(100);};
  await openDetail('Koneksi dan muat ulang database');
  if(!await evalJS('[...document.querySelectorAll("details[open] button")].some(b=>b.textContent.includes("Muat SQLite"))'))throw Error('Connection controls missing');
  await openDetail('Pemulihan backup');
  await click('Tampilkan backup');
  await waitFor('document.querySelector('+JSON.stringify('select[aria-label="Pilih backup"]')+').options.length>1');
  await openDetail('Panduan & keamanan Google Drive');
  if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Expanded mobile overflow');
  if(JSON.stringify(before)!==JSON.stringify(await evalJS('fetch("/api/workspace").then(r=>r.json())')))throw Error('Unexpected transaction write');
  const after=await evalJS('fetch("/api/workspace/backup-settings").then(r=>r.json())');
  if(after.enabled!==backupBefore.enabled||after.folder!==backupBefore.folder)throw Error('Unexpected backup configuration change');
  console.log('Main settings five viewports; connection, restore list, Drive guide; database and configuration unchanged: PASS');
} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
