import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {createServer as netServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createWorkspaceStore} from '../server/workspace.ts';
import {applyReceipt} from '../src/utils/operations.ts';
import type {PurchaseOrder} from '../src/types/inventory.ts';

const key='isolated-concurrency-fixture-key-only';
const role=process.argv[2];
if(role==='admin'||role==='warehouse'){
 process.env.TESTER_DATA_DIR=process.argv[3];
 let close:()=>Promise<void>;
 if(role==='admin'){
  const {createServer}=await import('vite');
  const {localWorkspacePlugin}=await import('../server/vite-workspace.ts');
  const server=await createServer({configFile:false,plugins:[localWorkspacePlugin()],server:{host:'127.0.0.1',port:0,strictPort:true}});
  await server.listen();
  const address=server.httpServer!.address();assert.ok(address&&typeof address!=='string');
  close=()=>server.close();process.send!({port:address.port});
 }else{
  const reserve=netServer();await new Promise<void>(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const address=reserve.address();assert.ok(address&&typeof address!=='string');
  const port=address.port;await new Promise<void>((resolve,reject)=>reserve.close(e=>e?reject(e):resolve()));
  const {createWarehouseServer}=await import('../server/warehouse-server.ts');
  const server=createWarehouseServer({host:'127.0.0.1',port,key,dbFile:join(process.argv[3],'tester.sqlite'),distDir:join(process.argv[3],'unused-dist')});
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  close=()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));process.send!({port});
 }
 process.once('message',()=>{void close().then(()=>process.disconnect());});
}else{
 test('admin and warehouse processes reject stale concurrent receipts without losing or duplicating data',{timeout:120000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'retail-concurrency-'));
  const children:ReturnType<typeof fork>[]=[];
  const start=async(kind:string)=>{
   const child=fork(fileURLToPath(import.meta.url),[kind,dir],{execArgv:[],stdio:['ignore','ignore','pipe','ipc']});children.push(child);
   let errors='';child.stderr?.on('data',data=>{errors+=data;});
   return new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(kind+' startup timeout: '+errors)),30000);
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.once('exit',code=>{clearTimeout(timer);reject(Error(kind+' exited '+code+': '+errors));});
    child.once('message',(message:{port:number})=>{clearTimeout(timer);resolve('http://127.0.0.1:'+message.port);});
   });
  };
  const makeOrder=(id:string):PurchaseOrder=>({id,poNumber:'PO-'+id,supplierId:'supplier',supplierName:'Supplier Fixture',paymentTermDays:30,status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',items:[{productId:'item',sku:'SKU',barcode:'BAR',name:'Barang Fixture',unit:'PCS',orderedQty:10,unitPrice:1000}]});
  const rounds=10,orders=Array.from({length:rounds},(_,i)=>['same-','partial-','different-a-','different-b-'].map(prefix=>makeOrder(prefix+i))).flat();
  const seed=createWorkspaceStore(join(dir,'tester.sqlite'));
  seed.save(0,{products:[],orders});seed.close();
  let observer:ReturnType<typeof createWorkspaceStore>|undefined;
  try{
   const [admin,warehouse]=await Promise.all([start('admin'),start('warehouse')]);
   observer=createWorkspaceStore(join(dir,'tester.sqlite'));
   const request=async(base:string,path:string,method='GET',body?:unknown)=>{
    const response=await fetch(base+path,{method,headers:{Origin:base,'Content-Type':'application/json','X-Workspace-Client':'tester',Authorization:'Bearer '+key},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:response.status,data:await response.json()};
   };
   const read=async()=>{const r=await request(admin,'/api/workspace');assert.equal(r.status,200);return r.data as ReturnType<typeof seed.read>;};
   const adminBody=(snapshot:ReturnType<typeof seed.read>,id:string,qty:number)=>{
    const order=snapshot.state!.orders.find(o=>o.id===id)!;
    const next=applyReceipt(order,order.items.map(i=>({...i,receivedGoodQty:qty,damagedQty:0})),{checkedBy:'Admin Fixture',deliveryNoteNo:'ADMIN-'+id,summaryNote:''}).order;
    return {revision:snapshot.revision,state:{...snapshot.state!,orders:snapshot.state!.orders.map(o=>o.id===id?next:o)}};
   };
   const warehouseBody=(snapshot:ReturnType<typeof seed.read>,id:string,qty:number)=>({revision:snapshot.revision,poId:id,checkedBy:'Gudang Fixture',deliveryNoteNo:'WAREHOUSE-'+id,summaryNote:'',lines:[{productId:'item',goodBase:qty,damagedBase:0,note:''}]});
   const auditCount=()=>{const db=new DatabaseSync(join(dir,'tester.sqlite'),{readOnly:true});try{return Number(db.prepare('SELECT COUNT(*) AS n FROM transaction_audit').get()!.n);}finally{db.close();}};
   let conflicts=0;
   for(let i=0;i<rounds;i++)for(const mode of ['same','partial','different']){
    const before=await read(),auditBefore=auditCount();
    const adminId=mode==='different'?'different-a-'+i:mode+'-'+i;
    const warehouseId=mode==='different'?'different-b-'+i:adminId;
    const a=adminBody(before,adminId,mode==='partial'?4:10),w=warehouseBody(before,warehouseId,mode==='partial'?6:10);
    const jobs=[()=>request(admin,'/api/workspace','PUT',a),()=>request(warehouse,'/api/warehouse/receipt','POST',w)];
    // Alternate dispatch order; the winner remains deliberately nondeterministic.
    const results=i%2?await Promise.all([jobs[1](),jobs[0]()]).then(([w,a])=>[a,w]):await Promise.all(jobs.map(run=>run()));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409],mode+' round '+i+': '+JSON.stringify(results));conflicts++;
    const adminWon=results[0].status===200,after=await read();
    assert.equal(after.revision,before.revision+1);assert.equal(auditCount(),auditBefore+1);
    assert.deepEqual(observer.read(),after,'independent SQLite connection sees committed state');
    for(const order of after.state!.orders){
     if(order.id===(adminWon?adminId:warehouseId)){
      assert.equal(order.receipts?.length,1);assert.equal(order.items[0].receivedGoodQty,mode==='partial'?(adminWon?4:6):10);
     }else assert.deepEqual(order,before.state!.orders.find(o=>o.id===order.id),'unrelated PO preserved');
    }
    const stale=adminWon?await jobs[1]():await jobs[0]();
    assert.equal(stale.status,409);assert.deepEqual(await read(),after);assert.equal(auditCount(),auditBefore+1);
    if(mode==='same'){
     // Refreshed full duplicate must still fail, rather than double-counting goods.
     const duplicate=await request(warehouse,'/api/warehouse/receipt','POST',{...w,revision:after.revision});
     assert.equal(duplicate.status,400);assert.deepEqual(await read(),after);
    }else{
     const retry=adminWon?await request(warehouse,'/api/warehouse/receipt','POST',warehouseBody(after,warehouseId,mode==='partial'?6:10)):await request(admin,'/api/workspace','PUT',adminBody(after,adminId,mode==='partial'?4:10));
     assert.equal(retry.status,200,JSON.stringify(retry));
     const final=await read();assert.equal(final.revision,before.revision+2);assert.equal(auditCount(),auditBefore+2);
     for(const id of new Set([adminId,warehouseId])){
      const order=final.state!.orders.find(o=>o.id===id)!;
      assert.equal(order.status,'completed');assert.equal(order.items[0].receivedGoodQty,10);assert.equal(order.receipts!.length,mode==='partial'?2:1);
      assert.equal(order.receipts!.reduce((sum,r)=>sum+r.items![0].goodQty,0),10);
     }
     assert.deepEqual(observer.read(),final);
    }
   }
   t.diagnostic('30 simultaneous admin/warehouse races: exactly one commit + one HTTP 409 each; stale retries unchanged; refreshed partial/different-PO retries preserved both receipts; no duplicates.');
   assert.equal(conflicts,30);
   observer.close();observer=undefined;
   const reopened=createWorkspaceStore(join(dir,'tester.sqlite'));
   try{assert.equal(reopened.read().revision,51);assert.equal(reopened.read().state!.orders.every(o=>o.status==='completed'&&o.items[0].receivedGoodQty===10),true);}finally{reopened.close();}
  }finally{
   observer?.close();
   await Promise.all(children.map(child=>new Promise<void>(resolve=>{
    if(child.exitCode!==null){resolve();return;}
    const timer=setTimeout(()=>child.kill(),5000);child.once('exit',()=>{clearTimeout(timer);resolve();});
    if(child.connected)child.send('close');else child.kill();
   })));
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
 });
}
