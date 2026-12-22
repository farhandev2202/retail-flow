import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const payload={code:"P'001",unit:'PCS',expectedMin:'10',expectedMax:'50.00',min:'12.25',max:'60'};
const initial={code:"P'001",unit:'PCS',min:'10.00',max:'50.00'};

test('writer configuration uses the same MySQL credentials as read, with no separate account',async()=>{
 const {resolveMinMaxWriterConfig}=await import('../server/minmax-write.ts');
 const base={TESTER_RETAIL_CLI:process.execPath,TESTER_RETAIL_HOST:'127.0.0.1',TESTER_RETAIL_PORT:'3306',TESTER_RETAIL_DATABASE:'db',TESTER_RETAIL_USER:'root',TESTER_RETAIL_PASSWORD:'secret'};
 assert.deepEqual(resolveMinMaxWriterConfig(base),{cli:process.execPath,host:'127.0.0.1',port:3306,database:'db',user:'root',password:'secret'});
 assert.equal(resolveMinMaxWriterConfig({...base,TESTER_RETAIL_DATABASE:''}),null);
 assert.equal(resolveMinMaxWriterConfig({...base,TESTER_RETAIL_CLI:''}),null);
});

test('only exact bounded decimal inputs for one SKU, no extra writable fields',async()=>{
 const {normalizeStockLimitEdit}=await import('../src/utils/stockLimitEdit.ts');
 assert.deepEqual(normalizeStockLimitEdit(payload),{...payload,expectedMin:'10.00',expectedMax:'50.00',max:'60.00'});
 for(const input of [null,[],{...payload,toko:99},{...payload,code:''},{...payload,code:'a'.repeat(26)},{...payload,unit:''},{...payload,min:'-1'},{...payload,min:'0.001'},{...payload,min:'1e3'},{...payload,min:'10000000000000'},{...payload,min:'70'},{...payload,min:''},{...payload,max:60},{...payload,min:'10',max:'50'}])assert.throws(()=>normalizeStockLimitEdit(input));
 assert.equal(normalizeStockLimitEdit({...payload,min:'9999999999999.99',max:'9999999999999.99'}).min,'9999999999999.99');
 assert.equal(normalizeStockLimitEdit({...payload,expectedMin:null,expectedMax:'-2',min:'0',max:'0'}).expectedMax,'-2.00');
});

test('writes one SKU after durable audit and read-back; backup includes history',async()=>{
 const {createMinMaxAudit,editStockLimits}=await import('../server/minmax-write.ts');
 const {createWorkspaceStore}=await import('../server/workspace.ts');
 const dir=mkdtempSync(join(tmpdir(),'minmax-edit-')),file=join(dir,'workspace.sqlite');
 const store=createWorkspaceStore(file);store.save(0,{products:[],orders:[]});
 const audit=createMinMaxAudit(file);
 let current={...initial};let updates=0;
 try{
  const result=await editStockLimits(payload,{
   read:async()=>({...current}),
   update:async(edit)=>{assert.equal(audit.history(payload.code)[0].status,'pending');assert.equal(edit.code,payload.code);assert.equal(edit.expectedMin,'10.00');assert.equal(edit.expectedMax,'50.00');updates++;current={...current,min:edit.min,max:edit.max};return 1;}
  },audit);
  assert.equal(updates,1);assert.deepEqual(result,{...initial,min:'12.25',max:'60.00'});
  const [event]=audit.history(payload.code);assert.equal(event.status,'applied');assert.equal(event.expectedMin,'10.00');assert.equal(event.expectedMax,'50.00');assert.equal(event.min,'12.25');assert.equal(event.max,'60.00');
  assert.equal(store.read().revision,1);assert.deepEqual(store.read().state?.orders,[]);
  const backup=join(dir,'backup.sqlite');store.backup(backup);const snapshot=new DatabaseSync(backup,{readOnly:true});try{assert.equal(snapshot.prepare('SELECT status FROM minmax_audit').get()?.status,'applied');}finally{snapshot.close();}
 }finally{audit.close();store.close();rmSync(dir,{recursive:true,force:true});}
});

test('rejects stale limits, changed base unit, missing SKU and CAS conflict',async()=>{
 const {createMinMaxAudit,editStockLimits}=await import('../server/minmax-write.ts');
 const audit=createMinMaxAudit(':memory:');let writes=0;
 try{
  for(const row of [{...initial,min:'11.00'},{...initial,unit:'BOX'},null]){
   await assert.rejects(editStockLimits(payload,{read:async()=>row,update:async()=>{writes++;return 1;}},audit),/Konflik versi/);
  }
  assert.equal(writes,0);
  await assert.rejects(editStockLimits(payload,{read:async()=>initial,update:async()=>0},audit),/Konflik versi/);
  assert.equal(audit.history(payload.code)[0].status,'conflict');
 }finally{audit.close();}
});

test('failed write or read-back cannot claim success; logs uncertain and does not retry',async()=>{
 const {createMinMaxAudit,editStockLimits}=await import('../server/minmax-write.ts');
 const audit=createMinMaxAudit(':memory:');let writes=0;
 try{
  await assert.rejects(editStockLimits(payload,{read:async()=>initial,update:async()=>{writes++;throw Error('connection lost');}},audit),/verifikasi/i);
  assert.equal(writes,1);assert.equal(audit.history(payload.code)[0].status,'uncertain');
  await assert.rejects(editStockLimits(payload,{read:async()=>initial,update:async()=>{writes++;return 1;}},audit),/verifikasi/i);
  assert.equal(writes,2);assert.equal(audit.history(payload.code)[0].status,'uncertain');
 }finally{audit.close();}
});
