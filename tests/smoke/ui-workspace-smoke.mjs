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
  const errors=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);});await call('Runtime.enable');
  const nav=async name=>{await evalJS('(()=>{const b=[...document.querySelectorAll("nav[aria-label=\\"Menu utama\\"] button")].find(b=>b.textContent.includes('+JSON.stringify(name)+'));if(!b)throw Error("nav missing");b.focus();b.click()})()');await delay(300);};
  const checkWidth=async label=>{const x=await evalJS('({page:document.documentElement.scrollWidth,viewport:innerWidth,nav:document.querySelector("nav").scrollWidth,navClient:document.querySelector("nav").clientWidth})');if(x.page>x.viewport+1||x.nav>x.navClient+1)throw Error(label+' overflow '+JSON.stringify(x));};
  const metrics=async(w,h)=>{await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(100);};
  for(const [w,h] of [[1440,900],[768,1024],[360,800]]){
   await metrics(w,h);
   for(const name of ['Ringkasan','Katalog Barang','Purchase Order','Penerimaan','Keuangan','Pengaturan']){
    await nav(name);
    if(name==='Katalog Barang')await waitFor('document.querySelector("tbody input[type=checkbox]")!==null');
    await checkWidth(w+' '+name);
   }
   await nav('Keuangan');await click('Termin Supplier');await waitFor('document.querySelector("input[aria-label=\\"Cari supplier termin\\"]")!==null');await checkWidth(w+' terms');
   await nav('Penerimaan');await click('Retur Supplier');await checkWidth(w+' returns');
   console.log(w+'px: six main pages + terms + returns no document/nav overflow');
  }
  const key=async name=>{const code=name==='Escape'?27:9;await call('Input.dispatchKeyEvent',{type:'keyDown',key:name,code:name,windowsVirtualKeyCode:code});await call('Input.dispatchKeyEvent',{type:'keyUp',key:name,code:name,windowsVirtualKeyCode:code});await delay(50);};
  await nav('Purchase Order');await waitFor('document.body.innerText.includes("Daftar Purchase Order")');
  await evalJS('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Detail");b.focus();b.click()})()');
  await waitFor('!!document.querySelector("dialog[open][aria-labelledby=\\"po-detail-title\\"]")');
  await checkWidth('mobile drawer');
  for(let n=0;n<12;n++){await key('Tab');const ok=await evalJS('document.querySelector("dialog[open]").contains(document.activeElement)||document.activeElement===document.body');if(!ok)throw Error('Focus escaped drawer');}
  await key('Escape');await waitFor('!document.querySelector("dialog[open]")');
  if(await evalJS('document.activeElement.textContent.trim()')!=='Detail')throw Error('Drawer focus not restored');
  console.log('Drawer native focus trap and Escape restoration: PASS');
  await metrics(1440,900);
  await evalJS('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Buat PO Baru"));b.focus();b.click()})()');
  await waitFor('!!document.querySelector("dialog[open][aria-labelledby=\\"create-po-title\\"]")');
  const id=(before.state.supplierTerms??[]).map(t=>t.supplierId);
  await evalJS('(()=>{const e=document.querySelector("dialog[open] select");const o=[...e.options].find(o=>o.value&&!'+JSON.stringify(id)+'.includes(o.value));if(!o)throw Error("unconfigured supplier missing");Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(e,o.value);e.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await evalJS('(()=>{const b=[...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent.trim()==="Atur termin");b.focus();b.click()})()');await waitFor('document.querySelectorAll("dialog[open]").length===2');
  await key('Escape');await waitFor('document.querySelectorAll("dialog[open]").length===1');if(await evalJS('document.activeElement.textContent.trim()')!=='Atur termin')throw Error('Nested focus not restored');
  await key('Escape');await waitFor('document.querySelectorAll("dialog[open]").length===0');
  console.log('Nested supplier term popup closes independently: PASS');
  await metrics(360,800);await nav('Katalog Barang');await waitFor('document.querySelector("tbody input[type=checkbox]")!==null');await evalJS('document.querySelector("tbody input[type=checkbox]").click()');
  await checkWidth('mobile selected catalog');await click('Buat draft PO');await waitFor('!!document.querySelector("dialog[open]")');await key('Escape');await waitFor('!document.querySelector("dialog[open]")');
  if(!await evalJS('document.querySelector("tbody input[type=checkbox]").checked'))throw Error('Selection lost');
  const after=await evalJS('fetch("/api/workspace").then(r=>r.json())');
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Data changed during UI smoke');
  if(errors.length)throw Error(errors.join("\n"));
  console.log('Catalog selection retained, no runtime errors, original data unchanged: PASS');

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
