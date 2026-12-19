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
  if(new URL(process.env.TESTER_UI_URL).port!=='5174')throw Error('Requires isolated preview');
  const nav=async name=>{await evalJS('(()=>{const b=[...document.querySelectorAll("nav button")].find(b=>b.textContent.includes('+JSON.stringify(name)+'));if(!b)throw Error("nav missing");b.click()})()');await delay(250);};
  await nav('Pengaturan');
  await waitFor('document.body.innerText.includes("Backup otomatis")&&document.body.innerText.includes("daily-")');
  const settings=()=>evalJS('fetch("/api/workspace/backup-settings").then(r=>r.json())');
  const initial=await settings();
  if(initial.enabled||!initial.latest)throw Error('Unexpected initial settings');
  for(const [width,height] of [[1440,900],[768,1024],[360,800]]){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(100);
   if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Settings overflow '+width);
  }
  await evalJS('document.querySelector('+JSON.stringify('input[aria-label="Aktifkan backup Google Drive"]')+').click()');
  const folder='input[aria-label="Folder Google Drive"]';
  await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(folder)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(process.env.TEST_DRIVE_FOLDER)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click('Simpan pengaturan backup');
  await waitFor('fetch("/api/workspace/backup-settings").then(r=>r.json()).then(s=>s.enabled&&!s.busy&&s.pending===0)');
  const configured=await settings();
  if(configured.driveError)throw Error(configured.driveError);
  await click('Backup SQLite');
  await waitFor('fetch("/api/workspace/backup-settings").then(r=>r.json()).then(s=>s.latest.startsWith("manual-")&&!s.busy&&s.pending===0)');
  const after=await settings();
  if(after.driveError)throw Error(after.driveError);
  const {createHash}=await import('node:crypto');
  const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
  if(await hash(join(after.localDirectory,after.latest))!==await hash(join(process.env.TEST_DRIVE_FOLDER,'FarhanDev Retail Backups',after.latest)))throw Error('Backup copy differs');
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(join(process.env.TEST_DRIVE_FOLDER,'FarhanDev Retail Backups',after.latest),{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('SELECT revision FROM workspace_meta').get().revision!==before.revision)throw Error('Backup snapshot invalid');}finally{db.close();}
  if(JSON.stringify(before)!==JSON.stringify(await evalJS('fetch("/api/workspace").then(r=>r.json())')))throw Error('Unexpected workspace write');
  console.log(JSON.stringify({schedule:true,desktopTabletMobile:true,configured:configured.enabled,manual:after.latest,copyHashMatch:true,integrity:'ok',unchanged:true}));

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
