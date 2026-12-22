import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createWorkspaceStore} from '../../server/workspace.ts';
import {mock} from 'node:test';

// Run with --experimental-test-module-mocks; never depend on operational MySQL.
mock.module('../../server/retail-read.ts',{namedExports:{readRetailMaster:async()=>({rows:[],at:new Date().toISOString()})}});
const {createWarehouseServer}=await import('../../server/warehouse-server.ts');


const profile=await mkdtemp(join(tmpdir(),'tester-realization-chrome-'));
const dbFile=join(profile,'tester.sqlite'),key=randomUUID()+randomUUID(),port=5186,host='127.0.0.1';
const order={id:'po-fixture',poNumber:'PO-REALIZATION-TEST',supplierId:'s',supplierName:'Supplier Test',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:30,items:[{productId:'fixture-product',name:'Keju Fixture',sku:'SKU-TEST',barcode:'TEST-100',unit:'PCS',orderedQty:5,unitPrice:5000},{productId:'fixture-pack',name:'Kemasan Fixture',sku:'PACK-TEST',barcode:'BOX-TEST',unit:'BOX',baseUnit:'PCS',unitFactor:12,orderedQty:1,unitPrice:100,receivingUnits:[{unit:'PCS',factor:1,barcode:'PCS-TEST'},{unit:'BOX',factor:12,barcode:'BOX-TEST'}]}]};
const db=createWorkspaceStore(dbFile);db.save(0,{products:[],orders:[order],supplierTerms:[{supplierId:'s',days:30}]});
const server=createWarehouseServer({host,port,key,pin:'123456',dbFile,distDir:resolve('dist')});
await new Promise((res,rej)=>{server.once('error',rej);server.listen(port,host,res)});
const chrome=spawn(process.env.CHROME_PATH??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+join(profile,'chrome'),'about:blank'],{stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let ws;let admin;
try{
 let debugPort;for(let i=0;i<80;i++){try{debugPort=Number((await readFile(join(profile,'chrome','DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await delay(150);}}
 assert.ok(debugPort,'Chrome debug port unavailable');
 const tabs=await(await fetch('http://127.0.0.1:'+debugPort+'/json/list')).json();
 ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
 let seq=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}};
 const call=(method,params={})=>new Promise((res,rej)=>{const id=++seq;pending.set(id,{resolve:res,reject:rej});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const waitFor=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await delay(100);}throw Error('Timeout: '+expression+' body: '+await evaluate('document.body.innerText'));};
 const click=async label=>{assert.ok(await evaluate('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim().includes('+JSON.stringify(label)+'));if(!b||b.disabled)return false;b.click();return true;})()'),label);await delay(150);};
 const field=async(sel,v)=>{await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');if(!e)throw Error("field missing");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(100);};
 const base='http://'+host+':'+port;
 await call('Page.navigate',{url:base+'/warehouse'});
 await waitFor('document.body.innerText.includes("Masuk terminal gudang")');
 await field('input[aria-label="PIN gudang"]','123456');await click('Masuk');
 await waitFor('document.body.innerText.includes("Realisasi PO")');
 await click('Realisasi PO');await click('Muat daftar realisasi');
 await waitFor('document.body.innerText.includes("PO-REALIZATION-TEST")');await click('Periksa barang');
 const formFields=await evaluate('[...document.querySelectorAll("form input")].map(e=>({type:e.type,label:e.parentElement.textContent}))');
 assert.ok(formFields.length>=10);
 await field('form input[type=text]:nth-of-type(1)','Petugas Test');
 const fields=await evaluate('[...document.querySelectorAll("form input")].map((e,i)=>({i,label:e.parentElement.textContent}))');
 const setAt=async(i,v)=>{await evaluate('(()=>{const e=document.querySelectorAll("form input")['+i+'];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(100);};
 for(const [label,value] of [['Petugas gudang','Petugas Test'],['Surat jalan','SJ-TEST'],['Nomor faktur','F-TEST'],['Tanggal faktur','2026-12-02'],['Scan barcode / cari SKU atau nama','TEST-100']]){const f=fields.find(e=>e.label===label);assert.ok(f,label);await setAt(f.i,value);}
 await click('Scan / cari barang');
 assert.equal(await evaluate('document.querySelector(\'input[aria-label="Qty baik Keju Fixture"]\').value'),'1');
 await field('input[aria-label="Qty baik Keju Fixture"]','4');await field('input[aria-label="Alasan Keju Fixture"]','Supplier kosong');
 assert.equal(await evaluate('document.querySelector(\'input[aria-label="Harga Kemasan Fixture"]\').value'),'100');
 assert.ok(await evaluate('document.body.innerText.includes("per 12 PCS")'));
 await field('input[aria-label="Qty baik Kemasan Fixture"]','12');
 await call('Page.enable');
 let dialogs=0;
 const dismissNavigation=e=>{const m=JSON.parse(e.data);if(m.method==='Page.javascriptDialogOpening'){dialogs++;void call('Page.handleJavaScriptDialog',{accept:false});}};
 ws.addEventListener('message',dismissNavigation);
 for(const label of ['Riwayat Penerimaan','Penerimaan','Muat ulang','Keluar']){
  const count=dialogs;
  await call('Runtime.evaluate',{expression:'setTimeout(()=>[...document.querySelectorAll("header button, nav button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+').click(),0)'});
  await waitFor('document.querySelector(\'input[aria-label="Qty baik Keju Fixture"]\')?.value==="4"');
  for(let i=0;i<30&&dialogs===count;i++)await delay(50);
  assert.equal(dialogs,count+1,'confirmation for '+label);
  assert.equal(await evaluate('document.querySelector(\'input[aria-label="Qty baik Kemasan Fixture"]\').value'),'12');
 }
 ws.removeEventListener('message',dismissNavigation);
 // Catalog fixture is intercepted only inside this isolated browser; no retail mutation.
 const extra={id:'fixture-extra',name:'Tambahan Fixture',sku:'EXTRA',barcode:'EXTRA-PCS',unit:'PCS',stock:0,purchaseUnits:[{unit:'BOX',factor:12,barcode:'EXTRA-BOX'}]};
 await evaluate('(()=>{const original=window.fetch.bind(window);window.fetch=(url,options)=>String(url).includes("realization-catalog")?Promise.resolve(new Response(JSON.stringify({products:['+JSON.stringify(extra)+']}),{headers:{"Content-Type":"application/json"}})):String(url).endsWith("/realization")&&options?.method==="POST"?new Promise(resolve=>{window.__sendRealization=()=>resolve(original(url,options));}):original(url,options);})()');
 const scanIndex=fields.find(e=>e.label==='Scan barcode / cari SKU atau nama').i;
 for(const expected of ['12','24']){await setAt(scanIndex,'EXTRA-BOX');await click('Scan / cari barang');assert.equal(await evaluate('document.querySelector(\'input[aria-label="Qty baik Tambahan Fixture"]\').value'),expected);}
 await click('Hapus');
 assert.ok(await evaluate('!document.querySelector(\'input[aria-label="Qty baik Tambahan Fixture"]\')'));
 for(const [width,height] of [[1440,900],[390,844]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(120);
  assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false,'overflow '+width);
  const shot=await call('Page.captureScreenshot',{format:'png'}),path=join(tmpdir(),'retail-realization-'+width+'.png');
  await writeFile(path,Buffer.from(shot.data,'base64'));console.log('Screenshot: '+path);
 }
 await call('Page.enable');ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Page.javascriptDialogOpening')void call('Page.handleJavaScriptDialog',{accept:true});});
 // Dispatch click without waiting for Runtime.evaluate completion while confirmation dialog is open.
 await call('Runtime.evaluate',{expression:'setTimeout(()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="Kirim ke admin").click(),50)'});
 await waitFor('typeof window.__sendRealization==="function"');
 assert.ok(await evaluate('[...document.querySelectorAll("header button, nav button")].every(b=>b.disabled)'),'navigation locked during POST');
 await evaluate('window.__sendRealization()');
 await waitFor('document.body.innerText.includes("Realisasi tersimpan")');
 const saved=db.read();assert.equal(saved.state.orders[0].realizations[0].total,20100);
 process.env.TESTER_DATA_DIR=profile;
 const {createServer}=await import('vite');
 admin=await createServer({configFile:resolve('vite.config.ts'),server:{host:'127.0.0.1',port:5187,strictPort:true}});
 await admin.listen();
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:'http://127.0.0.1:5187/'});
 await waitFor('[...document.querySelectorAll(".workspace-nav-item")].some(b=>b.textContent.includes("Penerimaan")&&!b.disabled)');
 await click('Penerimaan');await click('Realisasi & evaluasi');
 await waitFor('document.body.innerText.includes("Menunggu persetujuan")');

 const adminField=async(label,value)=>{await evaluate('(()=>{const e=[...document.querySelectorAll("label")].find(l=>l.textContent.startsWith('+JSON.stringify(label)+')).querySelector("input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(100);};
 await adminField('Nama admin','Admin Test');
 await call('Runtime.evaluate',{expression:'setTimeout(()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="Setujui final").click(),50)'});
 await waitFor('document.body.innerText.includes("Final")&&!document.body.innerText.includes("Menunggu persetujuan |")');
 assert.equal(db.read().state.orders[0].invoices[0].amount,20100);
 assert.ok(await evaluate('document.body.innerText.includes("Cetak / Simpan PDF")'));
 // Use the same printable document, suppressing the native dialog only in the test.
 await call('Runtime.evaluate',{expression:'(()=>{const open=window.open.bind(window);window.open=(...args)=>{const w=open(...args);if(w){w.print=()=>{};window.__fixturePopup=w;}return w;};[...document.querySelectorAll("button")].find(b=>b.textContent==="Cetak / Simpan PDF").click();})()',userGesture:true});
 await waitFor('window.__fixturePopup?.document.body.innerText.includes("Faktur Realisasi Final")');
 assert.ok(await evaluate('window.__fixturePopup.document.body.innerText.includes("Supplier kosong")'));
 const popupList=await(await fetch('http://127.0.0.1:'+debugPort+'/json/list')).json();
 const popup=popupList.find(t=>t.title==='Realisasi PO-REALIZATION-TEST');assert.ok(popup,'print document target');
 const printSocket=new WebSocket(popup.webSocketDebuggerUrl);
 try{
  await new Promise((res,rej)=>{printSocket.onopen=res;printSocket.onerror=rej});
  const pdf=await new Promise((res,rej)=>{printSocket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===1){if(m.error)rej(Error(JSON.stringify(m.error)));else res(m.result.data);}};printSocket.send(JSON.stringify({id:1,method:'Page.printToPDF',params:{printBackground:true,preferCSSPageSize:true}}));});
  assert.ok(pdf.startsWith('JVBER'),'PDF header');
 }finally{printSocket.close();}
 await evaluate('window.__fixturePopup.close()');
 await click('Keuangan');await waitFor('document.body.innerText.includes("F-TEST")');
 await click('Catat bayar');await field('form input[type=number]','5000');await field('form input:not([type])','BAYAR-TEST');await click('Simpan pembayaran');
 for(let n=0;n<60&&!db.read().state.orders[0].invoices[0].payments.length;n++)await delay(100);
 assert.equal(db.read().state.orders[0].invoices[0].payments[0].amount,5000);
 console.log('Chrome 1440/390, scan, manual Qty, submit, admin approval, invoice, generated PDF, history, payment: PASS');
}finally{ws?.close();chrome.kill();await admin?.close();await new Promise(res=>server.close(res));db.close();await delay(400);try{await rm(profile,{recursive:true,force:true});}catch{}}
