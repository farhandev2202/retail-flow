import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkspaceStore} from '../server/workspace.ts';
import {makeOrderItem} from '../src/utils/units.ts';
import {applyReceipt,correctReceiptQuantity} from '../src/utils/operations.ts';
import {reviseSentOrder} from '../src/utils/orderRevision.ts';
import {createInvoice,recordPayment,createReturn,dispatchReturn,receiveReplacement} from '../src/utils/supplierOperations.ts';
const item=makeOrderItem({id:'p',sku:'P',barcode:'001',name:'Barang',unit:'PCS',buyPrice:100,purchaseUnits:[{unit:'BOX',factor:12,barcode:'002'}]},2,'BOX');
const sent={id:'o',poNumber:'PO1',supplierId:'s',supplierName:'S',status:'sent',paymentTermDays:14,createdAt:'2026-12-14T00:00:00Z',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[item]};
const revised=reviseSentOrder(sent,{lines:[{productId:'p',baseQty:12,basePrice:100}],discount:0,taxAmount:0,reason:'Available'});
const received=applyReceipt(revised,[{...revised.items[0],receivedGoodQty:11/12,damagedQty:1/12,qcNote:'Cek'}],{checkedBy:'A',deliveryNoteNo:'SJ1',summaryNote:''}).order;
const requested=createReturn(received,{productId:'p',qty:1/12,reason:'Rusak',reference:'R1'},'r');
const replaced=receiveReplacement(dispatchReturn(requested,'r'),'r','SJ2').order;
const corrected=correctReceiptQuantity(replaced,'p',11/12,'Count').order;
const inv=createInvoice([corrected],corrected,{number:'INV',date:'2026-12-15',termDays:14,amount:1100,lines:[{productId:'p',qty:11/12}]},'i');
const billed={...corrected,invoices:[recordPayment(inv,{date:'2026-12-15',amount:1100,reference:'PAY'})]};
const state=JSON.parse(JSON.stringify({products:[],orders:[billed],supplierTerms:[{supplierId:'s',days:14}]}));
function legacy(file,payload=state){
 const db=new DatabaseSync(file);
 try{db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,revision INTEGER,payload TEXT,updated_at TEXT);CREATE TABLE workspace_audit(revision INTEGER PRIMARY KEY,updated_at TEXT,products INTEGER,orders INTEGER)');db.prepare('INSERT INTO workspace VALUES(1,7,?,?)').run(JSON.stringify(payload),'2026-12-15T00:00:00Z');db.prepare('INSERT INTO workspace_audit VALUES(7,?,0,1)').run('2026-12-15T00:00:00Z');}finally{db.close()}
}
test('legacy migration preserves complete history, revision, FK relations and relational authority',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-relational-'));const file=join(dir,'db.sqlite');
 try{legacy(file);const s=createWorkspaceStore(file);
 try{assert.deepEqual(s.read(),{revision:7,state});const db=new DatabaseSync(file);
 try{for(const [table,count] of Object.entries({purchase_orders:1,purchase_order_items:1,po_item_units:2,goods_receipts:2,receipt_items:2,po_revisions:1,supplier_invoices:1,invoice_items:1,supplier_payments:1,supplier_returns:1,receipt_corrections:1,supplier_terms:1}))assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,count,table);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='workspace'").get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM workspace_audit').get().n,1);
 db.exec('PRAGMA foreign_keys=ON');assert.throws(()=>db.exec("UPDATE purchase_order_items SET po_id='missing'"));
 assert.throws(()=>db.exec('UPDATE purchase_order_items SET unit_price=-1'));
 }finally{db.close()}
 s.save(7,{...state,supplierTerms:[{supplierId:'s',days:30}]});s.backup(join(dir,'new.sqlite'));
 assert.equal(s.read().revision,8);
 }finally{s.close()}
 const restored=createWorkspaceStore(file);try{assert.equal(restored.read().state.supplierTerms[0].days,30);legacy(join(dir,'old.sqlite'));assert.deepEqual(restored.restore(8,join(dir,'old.sqlite'),join(dir,'safe.sqlite')).state,state);assert.deepEqual(restored.read().state,state);}finally{restored.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('failed migration leaves original snapshot intact',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-relational-bad-'));const file=join(dir,'db.sqlite');
 try{const bad={...state,orders:[{...state.orders[0],items:[]}]};legacy(file,bad);assert.throws(()=>createWorkspaceStore(file));const db=new DatabaseSync(file,{readOnly:true});try{assert.deepEqual(JSON.parse(db.prepare('SELECT payload FROM workspace').get().payload),bad);assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='workspace_meta'").get().n,0);}finally{db.close()}}finally{rmSync(dir,{recursive:true,force:true})}
});
