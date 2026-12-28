import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectWarehouseOrders,projectWarehouseHistory,postWarehouseReceipt} from '../server/warehouse-api.ts';
const item={productId:'p',sku:'P',barcode:'001',name:'Barang',unit:'BOX',baseUnit:'PCS',unitFactor:12,unitPrice:1200,orderedQty:2,receivingUnits:[{unit:'PCS',factor:1,barcode:'001'},{unit:'BOX',factor:12,barcode:'002'}]};
const order={id:'o',poNumber:'PO1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-16T00:00:00Z',expectedDate:'2026-12-16',includeTax:true,discount:100,taxAmount:50,paymentTermDays:30,notes:'',items:[item]};
const state={products:[],orders:[order,{...order,id:'d',status:'draft'}],supplierTerms:[{supplierId:'s',days:30}]};
test('warehouse projection includes negotiated PO prices but excludes finance records',()=>{
 const list=projectWarehouseOrders(state.orders,[]);
 assert.equal(list.length,1);assert.equal(list[0].items[0].unitPrice,1200);assert.equal(list[0].discount,100);assert.equal(list[0].taxAmount,50);assert.equal(list[0].includeTax,true);
 for(const k of ['invoices','paymentTermDays','orderRevisions','replacementReturns'])assert.equal(k in list[0],false);
});
test('receipt uses authoritative PO snapshot and rejects stale, oversized or unknown lines',()=>{
 let snapshot={revision:7,state};
 const db={read:()=>snapshot,save:(revision,next)=>{assert.equal(revision,7);snapshot={revision:8,state:next};return snapshot}};
 const receipt={revision:7,poId:'o',checkedBy:'Staff',deliveryNoteNo:'SJ1',summaryNote:'',lines:[{productId:'p',goodBase:12,damagedBase:1,note:''}]};
 for(const bad of [{...receipt,revision:6},{...receipt,poId:'d'},{...receipt,lines:[{...receipt.lines[0],goodBase:25}]},{...receipt,lines:[{...receipt.lines[0],productId:'fake'}]}])assert.throws(()=>postWarehouseReceipt(db,bad));
 postWarehouseReceipt(db,receipt);
 assert.equal(snapshot.revision,8);assert.equal(snapshot.state.orders[0].items[0].unitPrice,1200);
 assert.equal(snapshot.state.orders[0].items[0].receivedGoodQty,1);
 assert.equal(snapshot.state.orders[0].items[0].damagedQty,1/12);
 assert.equal(snapshot.state.orders[0].status,'partial');
 assert.deepEqual(snapshot.state.supplierTerms,state.supplierTerms);
});

test('history preserves original receipt and excludes finance fields; correction is audited and reopens PO',async()=>{
 const {projectWarehouseHistory,postWarehouseCorrection}=await import('../server/warehouse-api.ts');
 const {validateWorkspaceTransition}=await import('../server/workspace-transition.ts');
 const {createWorkspaceStore}=await import('../server/workspace.ts');
 const {mkdtempSync,rmSync}=await import('node:fs');
 const {join}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const dir=mkdtempSync(join(tmpdir(),'warehouse-history-'));
 const db=createWorkspaceStore(join(dir,'tester.sqlite'));
 try{
  db.save(0,{...state,orders:[order]});
  postWarehouseReceipt(db,{revision:1,poId:'o',checkedBy:'Staff',deliveryNoteNo:'SJ1',summaryNote:'Original',lines:[{productId:'p',goodBase:24,damagedBase:0,note:''}]});
  const before=db.read(),h=projectWarehouseHistory(before.state.orders);
  assert.equal(h.length,1);assert.equal(h[0].receipts[0].items[0].goodQty,2);
  assert.equal(h[0].items[0].goodBase,24);assert.equal(h[0].items[0].canCorrect,true);
  assert.equal(h[0].items[0].unitPrice,1200);assert.deepEqual(h[0].totals,{subtotal:2400,discount:100,tax:50,total:2350});assert.equal('invoices' in h[0],false);assert.equal(JSON.stringify(h).includes('paymentTermDays'),false);
  const input={revision:2,poId:'o',productId:'p',goodBase:20,checkedBy:'Staff B',reason:'Salah hitung'};
  for(const bad of [{...input,revision:1},{...input,goodBase:25},{...input,goodBase:24},{...input,reason:''},{...input,checkedBy:''},{...input,productId:'fake'}])assert.throws(()=>postWarehouseCorrection(db,bad));
  assert.deepEqual(db.read(),before);
  postWarehouseCorrection(db,input);
  const after=db.read(),o=after.state.orders[0];
  assert.equal(after.revision,3);assert.equal(o.status,'partial');
  assert.deepEqual(o.receipts,before.state.orders[0].receipts);
  assert.equal(o.items[0].receivedGoodQty,20/12);assert.equal(o.items[0].unitPrice,1200);
  assert.equal(o.corrections[0].checkedBy,'Staff B');assert.equal(o.corrections[0].reason,'Salah hitung');
  assert.doesNotThrow(()=>validateWorkspaceTransition(before.state,after.state));
  const history=projectWarehouseHistory(after.state.orders)[0];assert.equal(history.corrections[0].qty,20/12);assert.equal(history.items[0].goodBase,20);assert.equal(history.items[0].unitFactor,12);
  const withRealization=projectWarehouseHistory([{...after.state.orders[0],realizations:[{id:'r1',status:'pending',submittedAt:'2026-12-16T00:00:00Z',checkedBy:'Staff',deliveryNoteNo:'SJ-R',invoiceNumber:'INV-R',invoiceDate:'2026-12-16',original:{subtotal:0,discount:0,tax:0,total:0,items:[]},lines:[],subtotal:1000,discount:0,tax:0,total:1000}]}])[0];
  assert.equal(withRealization.realizations?.length,1);assert.equal(withRealization.realizations?.[0].invoiceNumber,'INV-R');assert.equal(JSON.stringify(withRealization).includes('paymentTermDays'),false);
  const billed={...o,invoices:[{lines:[{productId:'p',qty:1}]}]};
  assert.equal(projectWarehouseHistory([billed])[0].items[0].canCorrect,false);
  assert.throws(()=>postWarehouseCorrection({read:()=>({revision:3,state:{...state,orders:[billed]}}),save:()=>{throw Error('must not save')}},{...input,revision:3,goodBase:18}),/admin/i);
 }finally{db.close();rmSync(dir,{recursive:true,force:true})}
});

test('history uses approved realization quantities and values for realized POs',()=>{
 const realization={id:'r1',status:'approved',submittedAt:'2026-12-17T01:00:00Z',checkedBy:'Gudang B',deliveryNoteNo:'SJ-R',invoiceNumber:'F-R',invoiceDate:'2026-12-17',original:{items:[{productId:'p',baseQty:24,orderedQty:2,unitPrice:1200}],subtotal:2400,discount:100,tax:50,total:2350},lines:[{productId:'p',goodBase:20,damagedBase:2,expectedBase:24,basePrice:100,priceFactor:12,reason:'Selisih',amount:1833}],subtotal:1833,discount:0,tax:0,total:1833,reviewedBy:'Admin',reviewedAt:'2026-12-17T02:00:00Z',reviewReason:''};
 const realized={...order,status:'completed',realizations:[realization]};
 const [history]=projectWarehouseHistory([realized]);
 assert.equal(history.items[0].goodBase,20);
 assert.equal(history.items[0].damagedBase,2);
 assert.equal(history.items[0].goodValue,2000);
 assert.equal(history.realizations?.[0].deliveryNoteNo,'SJ-R');
});
test('receipt reference amounts use PO unit price and exact base conversion',async()=>{
 const {receiptReferenceAmount}=await import('../src/utils/receiptPrices.ts');
 assert.equal(receiptReferenceAmount(item,12),1200);
 assert.equal(receiptReferenceAmount(item,1),100);
 assert.equal(receiptReferenceAmount({...item,unitPrice:100},1),8);
 assert.equal(receiptReferenceAmount({...item,unitPrice:100},3),25);
 assert.equal(receiptReferenceAmount({...item,unitPrice:101,unitFactor:2},1),51);
 assert.throws(()=>receiptReferenceAmount(item,25));
 assert.throws(()=>receiptReferenceAmount(item,-1));
});
