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
  const key=(await readFile(process.env.STATION_TEST_KEY_FILE,'utf8')).trim();
  await waitFor('document.body?.innerText.includes("Masuk terminal gudang")');
  const sel='input[aria-label="Kunci akses gudang"]';
  await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(key)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click('Masuk');
  await waitFor('document.title.includes("PT Uji Retail")&&document.querySelector("header").innerText.includes("Cabang Uji")&&!!document.querySelector("header img")');
  await click('Riwayat Penerimaan');await waitFor('document.body?.innerText.includes("Riwayat Penerimaan")&&!!document.querySelector("tbody button")');
  await evalJS('document.querySelector("tbody button").click()');await waitFor('!!document.querySelector("dialog[open]")');
  if(!await evalJS('[...document.querySelectorAll("dialog button")].some(b=>b.textContent.includes("Cetak bukti penerimaan"))'))throw Error('Receipt print missing');
  for(const [w,h] of [[1440,900],[390,844]]){
    await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(80);
    if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Warehouse brand overflow');
  }
  console.log('Warehouse brand, logo, tab title, receipt print action: PASS');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
