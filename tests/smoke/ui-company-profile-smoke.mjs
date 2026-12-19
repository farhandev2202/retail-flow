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
  if(new URL(process.env.TESTER_UI_URL).port!=='5174')throw Error('Isolated preview required');
  await click('Pengaturan');await waitFor('!!document.querySelector("form[aria-label=\\"Profil perusahaan\\"]")');
  const field=async(label,v,type='HTMLInputElement')=>{const sel='[aria-label='+JSON.stringify(label)+']';await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor('+type+'.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(80);};
  await field('Nama perusahaan','PT Uji Retail');
  await field('Cabang atau divisi','Cabang Uji');
  await field('Alamat perusahaan','Jl. Contoh 1','HTMLTextAreaElement');
  await field('Telepon perusahaan','081200000000');
  await field('Email perusahaan','ops@example.test');
  await field('NPWP perusahaan','123456789');
  await evalJS('(()=>{const e=[...document.querySelectorAll("summary")].find(e=>e.textContent.includes("Pengaturan dokumen tambahan"));e.click()})()');
  await field('Prefix nomor PO','KL-PO');
  await field('Nama penanggung jawab','Petugas Uji');
  await field('Jabatan penandatangan','Purchasing Manager');
  await field('Catatan standar PO','Catatan standar uji','HTMLTextAreaElement');
  await evalJS('(()=>{const e=[...document.querySelectorAll("label")].find(e=>e.textContent.includes("Tampilkan NPWP di PDF"));if(!e.querySelector("input").checked)e.querySelector("input").click()})()');
  await call('DOM.enable');
  const doc=await call('DOM.getDocument');
  const input=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[aria-label="Logo perusahaan"]'});
  await call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[process.env.TEST_PROFILE_LOGO]});
  await waitFor('!!document.querySelector("img[alt=\\"Logo perusahaan\\"]")');
  for(const [w,h] of [[1440,900],[1024,768],[768,1024],[390,844],[360,800]]){
   await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(100);
   if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Profile overflow '+w);
  }
  await click('Simpan Profil Perusahaan');
  await waitFor('fetch("/api/workspace").then(r=>r.json()).then(s=>s.state.companyProfile?.companyName==="PT Uji Retail")');
  const after=await evalJS('fetch("/api/workspace").then(r=>r.json())');
  if(after.revision!==before.revision+1||JSON.stringify(after.state.orders)!==JSON.stringify(before.state.orders)||!after.state.companyProfile.logo.startsWith('data:image/jpeg;base64,')||after.state.companyProfile.poPrefix!=='KL-PO')throw Error('Profile save changed orders or lost logo');
  await call('Page.reload');await waitFor('document.title.includes("PT Uji Retail")&&document.body?.innerText.includes("SQLite lokal")');
  if(!await evalJS('document.querySelector("header").innerText.includes("Cabang Uji")&&!!document.querySelector("header img")'))throw Error('Brand missing after reload');
  await click('Purchase Order');await delay(1200);await click('Buat PO Baru');
  await waitFor('!!document.querySelector("dialog[open]")');
  const note=await evalJS('document.querySelector('+JSON.stringify('textarea[aria-label="Catatan supplier / gudang"]')+').value');
  if(note!=='Catatan standar uji')throw Error('Default note missing');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  console.log(JSON.stringify({profileSaved:true,logo:true,branch:true,prefix:after.state.companyProfile.poPrefix,defaultNote:true,oldOrdersUnchanged:true,viewports:5,revision:after.revision}));

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
