import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createWorkspaceStore } from '../server/workspace.ts';
import { INITIAL_PRODUCTS, INITIAL_POS } from './fixtures/inventory.ts';
test('SQLite snapshots are atomic, durable, validated and revision checked',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-db-'));
 try {
  const file=join(dir,'workspace.sqlite');
  const store=createWorkspaceStore(file);
  const state={products:INITIAL_PRODUCTS,orders:INITIAL_POS};
  assert.equal(store.read().revision,0);
  assert.equal(store.save(0,state).revision,1);
  assert.throws(()=>store.save(0,state),/versi/i);
  assert.throws(()=>store.save(1,{...state,products:[{...state.products[0],stock:-1}]}),/valid/i);
  const badReceipt=structuredClone(state);
  badReceipt.orders[0].receipts=[{checkedAt:'not-a-date',checkedBy:'',deliveryNoteNo:'',summaryNote:'',hasDiscrepancy:false}];
  assert.throws(()=>store.save(1,badReceipt),/valid/i);
  const badCorrection=structuredClone(state);
  badCorrection.orders[0].corrections=[{productId:state.orders[0].items[0].productId,previous:1,qty:2,reason:'',at:'not-a-date'}];
  assert.throws(()=>store.save(1,badCorrection),/valid/i);
  const backup=join(dir,'backup.sqlite');
  store.backup(backup);
  store.close();
  const reopened=createWorkspaceStore(file);
  assert.deepEqual(reopened.read().state,state);
  reopened.close();
  const recovered=createWorkspaceStore(backup);
  assert.deepEqual(recovered.read().state,state);
  recovered.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('restore verifies backup and writes a new revision with safety copy',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-restore-'));
 try{
  const store=createWorkspaceStore(join(dir,'workspace.sqlite'));
  const state={products:INITIAL_PRODUCTS,orders:INITIAL_POS};
  store.save(0,state);
  const backup=join(dir,'old.sqlite'),safety=join(dir,'safety.sqlite');
  store.backup(backup);
  const changed={...state,products:state.products.map((p,i)=>i===0?{...p,stock:p.stock+10}:p)};
  store.save(1,changed);
  assert.throws(()=>store.restore(1,backup,safety),/versi/i);
  assert.equal(store.restore(2,backup,safety).revision,3);
  assert.deepEqual(store.read().state,state);
  store.close();
  const recovered=createWorkspaceStore(safety);
  assert.deepEqual(recovered.read().state,changed);
  recovered.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
import {transactionsOnly} from '../src/utils/liveCatalog.ts';

test('legacy backup restore retains transactions but never restores cached catalog',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-live-restore-'));
 const store=createWorkspaceStore(join(dir,'workspace.sqlite'));
 try{
  const old={products:INITIAL_PRODUCTS,orders:INITIAL_POS};
  store.save(0,old);
  const backup=join(dir,'old.sqlite');
  store.backup(backup);
  store.save(1,transactionsOnly(old));
  assert.deepEqual(store.restore(2,backup,join(dir,'safety.sqlite'),transactionsOnly).state,{products:[],orders:INITIAL_POS});
 }finally{store.close();rmSync(dir,{recursive:true,force:true})}
});

test('backup publishes only validated snapshots and refuses overwrites',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {existsSync,readdirSync}=await import('node:fs');
 const dir=mkdtempSync(join(tmpdir(),'tester-backup-publish-'));
 const file=join(dir,'db.sqlite'),target=join(dir,'valid.sqlite'),invalid=join(dir,'invalid.sqlite');
 const store=createWorkspaceStore(file);
 try{
  const state={products:INITIAL_PRODUCTS,orders:INITIAL_POS};
  store.save(0,state);store.backup(target);
  assert.throws(()=>store.backup(target),/sudah ada/i);
  const db=new DatabaseSync(file);
  try{db.exec("UPDATE purchase_order_items SET name='' WHERE row_id=(SELECT min(row_id) FROM purchase_order_items)");}finally{db.close();}
  assert.throws(()=>store.backup(invalid),/tidak valid/i);
  assert.equal(existsSync(invalid),false);
  assert.equal(readdirSync(dir).some(n=>n.startsWith('.backup-tmp-')),false);
  const original=new DatabaseSync(target,{readOnly:true});try{assert.equal(original.prepare('PRAGMA integrity_check').get().integrity_check,'ok');}finally{original.close();}
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
