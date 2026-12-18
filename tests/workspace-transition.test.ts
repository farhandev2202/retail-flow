import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateWorkspaceTransition} from '../server/workspace-transition.ts';
import {applyReceipt,correctReceiptQuantity} from '../src/utils/operations.ts';
import {reviseSentOrder} from '../src/utils/orderRevision.ts';
import {createInvoice,recordPayment,createReturn,dispatchReturn,receiveReplacement} from '../src/utils/supplierOperations.ts';
const i={productId:'p',sku:'P',barcode:'001',name:'Barang',unit:'PCS',unitPrice:100,orderedQty:10};
const draft={id:'o',poNumber:'PO1',supplierId:'s',supplierName:'S',status:'draft',paymentTermDays:0,createdAt:'2026-12-14T00:00:00Z',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[i]};
const sent={...draft,status:'sent'};
const state=(o,terms=[{supplierId:'s',days:0}])=>({products:[],orders:o?[o]:[],supplierTerms:terms});
const transition=(a,b)=>validateWorkspaceTransition(state(a),state(b));
const receive=(o,g,b,n)=>applyReceipt(o,[{...o.items[0],receivedGoodQty:g,damagedQty:b,qcNote:'Cek'}],{checkedBy:'A',deliveryNoteNo:n,summaryNote:''}).order;
test('blocks deletion, arbitrary status, malformed receipt and tampered financial history',()=>{
 const done=receive(sent,10,0,'SJ1');
 for(const next of [undefined,{...done,status:'sent'},{...done,items:[{...done.items[0],unitPrice:99}]},{...done,receipts:[],receivingLog:undefined},{...done,receipts:[{}]},{...done,expectedDate:'bad'}])assert.throws(()=>transition(done,next));
 assert.throws(()=>transition(sent,{...sent,status:'completed'}));
 assert.throws(()=>validateWorkspaceTransition(state(sent),state(sent,[])));
 assert.throws(()=>transition(undefined,done));
 const inv=createInvoice([done],done,{number:'INV',date:'2026-12-15',termDays:0,amount:1000,lines:[{productId:'p',qty:10}]},'i');
 const billed={...done,invoices:[inv]};
 const paid={...billed,invoices:[recordPayment(inv,{date:'2026-12-15',amount:1000,reference:'PAY'})]};
 assert.throws(()=>transition(paid,billed));
 assert.throws(()=>transition(billed,done));
});
test('permits real operations including partial receipts, revisions, invoice and payment',()=>{
 transition(undefined,draft);transition(draft,sent);
 const revised=reviseSentOrder(sent,{lines:[{productId:'p',baseQty:8,basePrice:120}],discount:0,taxAmount:0,reason:'Available'});
 transition(sent,revised);
 const partial=receive(revised,3,1,'SJ1');transition(revised,partial);
 const done=receive(partial,4,0,'SJ2');transition(partial,done);
 const requested=createReturn(done,{productId:'p',qty:1,reason:'Rusak',reference:'R1'},'r');transition(done,requested);
 const dispatched=dispatchReturn(requested,'r');transition(requested,dispatched);
 const replaced=receiveReplacement(dispatched,'r','SJ3').order;transition(dispatched,replaced);
 const corrected=correctReceiptQuantity(replaced,'p',7,'Count').order;transition(replaced,corrected);
 const inv=createInvoice([corrected],corrected,{number:'INV',date:'2026-12-15',termDays:0,amount:840,lines:[{productId:'p',qty:7}]},'i');
 const billed={...corrected,invoices:[inv]};transition(corrected,billed);
 transition(billed,{...billed,invoices:[recordPayment(inv,{date:'2026-12-15',amount:840,reference:'PAY'})]});
 transition(sent,{...sent,status:'cancelled',cancelledAt:'2026-12-15T00:00:00Z',cancelReason:'Cancel'});
});

test('transaction audit stores before and after snapshots atomically',async()=>{
 const {createWorkspaceStore}=await import('../server/workspace.ts');
 const {DatabaseSync}=await import('node:sqlite');
 const {mkdtempSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'tester-audit-'));
 const file=join(dir,'db.sqlite');
 const store=createWorkspaceStore(file);
 try{
  store.save(0,state(draft));
  store.save(1,state(sent));
  assert.throws(()=>store.save(1,state(sent)));
  const db=new DatabaseSync(file,{readOnly:true});
  try{
   const events=db.prepare('SELECT entity_type,action,before_json,after_json FROM transaction_audit ORDER BY id').all();
   assert.equal(events.length,3);
   const updated=events.find(e=>e.entity_type==='purchase_order'&&e.action==='updated');
   assert.equal(JSON.parse(updated.before_json).status,'draft');
   assert.equal(JSON.parse(updated.after_json).status,'sent');
  }finally{db.close();}
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
