import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInvoice,recordPayment,createReturn,dispatchReturn,receiveReplacement,returnAvailable} from '../src/utils/supplierOperations.ts';
import {adjustInvoice,invoicePosition,replayInvoiceLedger,financeSummary,closeReturn} from '../src/utils/financeLedger.ts';
import {validWorkspace,createWorkspaceStore} from '../server/workspace.ts';
import {validateWorkspaceTransition} from '../server/workspace-transition.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const item={productId:'p',sku:'P',barcode:'001',name:'Barang',unit:'PCS',unitPrice:100,orderedQty:11,receivedGoodQty:10,damagedQty:1};
const po={id:'o',poNumber:'PO1',supplierId:'s',supplierName:'S',status:'discrepancy',paymentTermDays:14,createdAt:'2026-12-14T00:00:00Z',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[item]};
const invoice=createInvoice([po],po,{number:'INV',date:'2026-12-15',termDays:14,amount:1000,lines:[{productId:'p',qty:10}]},'i');
const pay=(i,n,ref)=>recordPayment(i,{date:'2026-12-16',amount:n,reference:ref});
const adjust=(i,kind,amount,reference,targetReference)=>adjustInvoice(i,{kind,amount,reference,targetReference,date:'2026-12-16',reason:'Bukti supplier'});
const ws=i=>({products:[],orders:[{...po,invoices:[i]}],supplierTerms:[{supplierId:'s',days:14}]});
test('payment validation reports the specific cause, including duplicate proof',()=>{
 const paid=pay(invoice,100,'P1');
 assert.throws(()=>pay(paid,100,'p1'),/Bukti pembayaran sudah tercatat/);
 assert.throws(()=>pay(invoice,1001,'P2'),/melebihi sisa tagihan/);
 assert.throws(()=>recordPayment(invoice,{date:'2026-12-14',amount:100,reference:'P3'}),/Tanggal pembayaran/);
});
test('credit reduces debt, refund only settles excess cash, and ledger replays interleaved events',()=>{
 let i=pay(invoice,600,'P1');i=adjust(i,'credit',500,'CN1');assert.deepEqual(invoicePosition(i),{credit:500,netInvoice:500,paid:600,refund:0,balance:0,refundable:100});
 assert.throws(()=>adjust(i,'refund',101,'RF1'));i=adjust(i,'refund',100,'RF1');assert.equal(invoicePosition(i).refundable,0);
 assert.throws(()=>adjust(i,'refund',1,'RF2'));assert.throws(()=>adjust(i,'credit',501,'CN2'));
 assert.equal(validWorkspace(ws(i)),true);assert.deepEqual(replayInvoiceLedger(invoice,i),i);
 const s=financeSummary(ws(i).orders,'2026-12-30');assert.equal(s.payable,0);assert.equal(s.refundable,0);assert.equal(s.refunds,100);
});
test('reversal preserves original payment and rejects duplicate/reversal after refund if cash becomes negative',()=>{
 const p=pay(invoice,600,'P1');const reversed=adjust(p,'reverse_payment',600,'COR1','P1');
 assert.equal(reversed.payments.length,1);assert.equal(invoicePosition(reversed).balance,1000);
 assert.throws(()=>adjust(reversed,'reverse_payment',600,'COR2','P1'));
 const corrected=pay(reversed,400,'P2');assert.equal(invoicePosition(corrected).paid,400);
 assert.equal(validWorkspace(ws(corrected)),true);
 const tampered={...corrected,adjustments:[]};assert.throws(()=>validateWorkspaceTransition(ws(corrected),ws(tampered)));
 assert.doesNotThrow(()=>validateWorkspaceTransition(ws(p),ws(reversed)));
 assert.doesNotThrow(()=>validateWorkspaceTransition(ws(reversed),ws(corrected)));
 assert.equal(financeSummary(ws(corrected).orders,'2026-12-29').dueToday,600);
 assert.equal(financeSummary(ws(corrected).orders,'2026-12-30').overdue,600);
});
test('retur closure keeps rejected goods and prevents second replacement or duplicate claim',()=>{
 const sent=dispatchReturn(createReturn(po,{productId:'p',qty:1,reason:'Rusak',reference:'R1'},'r'),'r');
 const done=closeReturn(sent,'r','CONF1','Tidak ditagih, supplier setuju');
 assert.equal(done.items[0].damagedQty,1);assert.equal(done.status,'discrepancy');assert.equal(returnAvailable(done,'p'),0);
 assert.throws(()=>receiveReplacement(done,'r','SJ'));assert.throws(()=>closeReturn(done,'r','CONF2','again'));
 const a={products:[],orders:[sent]},b={products:[],orders:[done]};
 assert.equal(validWorkspace(b),true);assert.doesNotThrow(()=>validateWorkspaceTransition(a,b));
});
test('finance ledger persists as relational records and survives backup',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-ledger-'));
 try{const f=join(dir,'db.sqlite'),store=createWorkspaceStore(f);
 try{const i=adjust(pay(invoice,600,'P1'),'credit',500,'CN1');const state=ws(i);store.save(0,state);assert.deepEqual(store.read().state,state);
 const db=new DatabaseSync(f,{readOnly:true});try{assert.equal(db.prepare('SELECT count(*) n FROM invoice_adjustments').get().n,1);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);}finally{db.close()}
 store.backup(join(dir,'backup.sqlite'));
 }finally{store.close()}
 const b=createWorkspaceStore(join(dir,'backup.sqlite'));try{assert.equal(invoicePosition(b.read().state.orders[0].invoices[0]).refundable,100);}finally{b.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('v2 backups with invoices and returns migrate without altering history',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-ledger-v2-'));
 try{
  const file=join(dir,'legacy.sqlite'),store=createWorkspaceStore(file);
  const state=JSON.parse(JSON.stringify({products:[],orders:[dispatchReturn(createReturn({...po,invoices:[pay(invoice,600,'P1')]},{productId:'p',qty:1,reason:'Rusak',reference:'R1'},'r'),'r')],supplierTerms:[{supplierId:'s',days:14}]}));
  store.save(0,state);store.close();
  const old=new DatabaseSync(file);try{old.exec('DROP TABLE invoice_adjustments; DROP TABLE return_closures; PRAGMA user_version=2');}finally{old.close();}
  const restored=createWorkspaceStore(file);
  try{assert.deepEqual(restored.read(),{revision:1,state});restored.backup(join(dir,'after.sqlite'));}finally{restored.close();}
  const db=new DatabaseSync(file,{readOnly:true});try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,3);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);}finally{db.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});
