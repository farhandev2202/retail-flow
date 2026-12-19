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
  const request=async path=>{const r=await fetch(new URL('/api/warehouse/'+path,base),{headers:{Authorization:'Bearer '+key}});if(!r.ok)throw Error('API '+r.status);return r.json();};
  const before=await request('queue'),history=await request('history');
  const po=before.orders.find(o=>o.items.some(i=>i.unitPrice>0&&(i.unitFactor??1)>1))??before.orders[0];
  const item=po.items[0];
  const rupiah=n=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n).replace(/\s/g,'');
  const field=async(sel,v,type='HTMLInputElement')=>{await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor('+type+'.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("'+(type==='HTMLSelectElement'?'change':'input')+'",{bubbles:true}));})()');await delay(100);};
  const contains=async(selector,value)=>evalJS('document.querySelector('+JSON.stringify(selector)+').innerText.replace(/\\s/g,"").includes('+JSON.stringify(rupiah(value))+')');
  await field('input[aria-label="Kunci akses gudang"]',key);await click('Masuk');
  await waitFor('document.body.innerText.includes("Antrean penerimaan")');
  await field('input[aria-label="Cari PO penerimaan"]',po.poNumber);await click('Mulai Pengecekan Ulang');
  await waitFor('!!document.querySelector(".warehouse-focus")');
  if(!await contains('.warehouse-focus',item.unitPrice))throw Error('Missing original PO price');
  const unit='select[aria-label='+JSON.stringify('Satuan pengecekan '+item.name)+']';
  const qty='input[aria-label='+JSON.stringify('Qty baik '+item.name)+']';
  if((item.unitFactor??1)>1){
    await field(unit,item.baseUnit,'HTMLSelectElement');
  }
  await field(qty,'1');
  const expected=Math.round(item.unitPrice/(item.unitFactor??1));
  if(!await contains('.warehouse-focus',expected))throw Error('Converted good value missing');
  const summary='section[aria-label="Ringkasan harga PO"]';
  const subtotal=po.items.reduce((a,i)=>a+i.orderedQty*i.unitPrice,0);
  const total=subtotal-(po.discount??0)+(po.taxAmount??(po.includeTax?Math.round(subtotal*.11):0));
  if(!await contains(summary,total)||!await contains(summary,expected))throw Error('PO total or good value wrong');
  for(const [width,height] of [[1440,900],[768,1024],[360,800]]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(120);
    if(await evalJS('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Overflow '+width);
  }
  await evalJS('document.querySelector('+JSON.stringify('button[aria-label="Kembali ke antrean"]')+').click()');
  await click('Riwayat Penerimaan');
  const h=history.orders[0],detail='button[aria-label='+JSON.stringify('Detail penerimaan '+h.poNumber)+']';
  await waitFor('!!document.querySelector('+JSON.stringify(detail)+')');
  await evalJS('document.querySelector('+JSON.stringify(detail)+').click()');
  await waitFor('!!document.querySelector("dialog[open]")');
  if(!await contains(summary,h.totals.total))throw Error('History PO total missing');
  if(JSON.stringify(before)!==JSON.stringify(await request('queue'))||JSON.stringify(history)!==JSON.stringify(await request('history')))throw Error('Unexpected data mutation');
  console.log(JSON.stringify({order:po.poNumber,unit:item.unit,price:item.unitPrice,baseUnit:item.baseUnit,goodValue:expected,total,historyTotal:h.totals.total,responsive:true,unchanged:true}));

} finally {ws?.close();chrome.kill();await delay(500);try{await rm(profile,{recursive:true,force:true})}catch{}}
