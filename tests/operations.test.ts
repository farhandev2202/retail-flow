import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReceipt, canCancelOrder, correctReceiptQuantity, stockSummary, needsSupplierAttention, pendingRealizationCount } from '../src/utils/operations.ts';
import { calcPOTotals } from '../src/utils/format.ts';
const p={id:'p',sku:'P',barcode:'001',name:'Barang',category:'Snack',unit:'pcs',buyPrice:100,stock:3,minStock:5,maxStock:20,defaultSupplierId:'s'};
const line={productId:'p',sku:'P',barcode:'001',name:'Barang',unit:'pcs',unitPrice:100,orderedQty:10};
const order={id:'o',poNumber:'PO-1',supplierId:'s',supplierName:'S',status:'sent',createdAt:'2026-12-14',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[line]};
const meta={checkedBy:'Petugas',deliveryNoteNo:'SJ-1',summaryNote:''};
test('partial receipt posts only new good units and allows later receipt',()=>{
 const first=applyReceipt(order,[{...line,receivedGoodQty:4,damagedQty:1}],meta);
 assert.equal(first.order.status,'partial');assert.equal(first.stockDelta.get('p'),4);
 assert.equal(first.order.items[0].receivedGoodQty,4);
 const second=applyReceipt(first.order,[{...line,receivedGoodQty:5,damagedQty:0}],{...meta,deliveryNoteNo:'SJ-2'});
 assert.equal(second.order.status,'discrepancy');assert.equal(second.stockDelta.get('p'),5);
 assert.equal(second.order.items[0].receivedGoodQty,9);assert.equal(second.order.receipts.length,2);
 assert.throws(()=>applyReceipt(first.order,[{...line,receivedGoodQty:6,damagedQty:0}],meta));
 assert.throws(()=>applyReceipt(first.order,[{...line,receivedGoodQty:0,damagedQty:0}],meta));
 assert.throws(()=>applyReceipt(first.order,[{...line,receivedGoodQty:1,damagedQty:0}],meta));
});
test('cancellation only before receipt and corrections reduce recorded good qty',()=>{
 assert.equal(canCancelOrder(order),true);
 const first=applyReceipt(order,[{...line,receivedGoodQty:4,damagedQty:0}],meta);
 assert.equal(canCancelOrder(first.order),false);
 const c=correctReceiptQuantity(first.order,'p',2,'Salah hitung');
 assert.equal(c.order.items[0].receivedGoodQty,2);assert.equal(c.stockDelta.get('p'),-2);
 assert.throws(()=>correctReceiptQuantity(first.order,'p',5,'Salah hitung'));
});
test('nominal pricing preserves legacy tax and rejects invalid amounts',()=>{
 assert.equal(calcPOTotals([line],true).total,1110);
 assert.deepEqual(calcPOTotals([line],false,100,50),{subtotal:1000,discount:100,tax:50,total:950});
 assert.throws(()=>calcPOTotals([line],false,1001,0));
});
test('summary separates stock and estimated reorder',()=>{
 const s=stockSummary([p],[]);
 assert.equal(s.inventoryValue,300);assert.equal(s.estimatedOrder,1700);assert.equal(s.counts.low,1);
});
test('retail inventory value uses raw source cost instead of rounded buy price',()=>{
 const retail={...p,stock:12,minStock:5,maxStock:20,buyPrice:813,retail:{sourcePrice:812.76,active:true,movements:[]}};
 const s=stockSummary([retail],[]);
 assert.ok(Math.abs(s.inventoryValue-9753.12)<1e-9);assert.ok(Math.abs(s.estimatedOrder-6502.08)<1e-9);
});
test('dashboard attention flag covers damaged qty and returns, not only discrepancy status',()=>{
 assert.equal(needsSupplierAttention({...order,status:'sent'}),false);
 assert.equal(needsSupplierAttention({...order,status:'discrepancy'}),true);
 assert.equal(needsSupplierAttention({...order,status:'partial',items:[{...line,damagedQty:12}]}),true);
 assert.equal(needsSupplierAttention({...order,replacementReturns:[{id:'r',productId:'p',qty:1,reason:'x',reference:'R1',status:'requested',createdAt:'2026-12-14'}]}),true);
 assert.equal(needsSupplierAttention({...order,status:'completed',realizations:[{lines:[{goodBase:4,damagedBase:1,expectedBase:5}]}]}),true);
 assert.equal(needsSupplierAttention({...order,status:'completed',realizations:[{lines:[{goodBase:5,damagedBase:0,expectedBase:5}]}]}),false);
});
test('pending realization count only counts orders waiting for admin decision',()=>{
 assert.equal(pendingRealizationCount([order]),0);
 assert.equal(pendingRealizationCount([{...order,realizations:[{status:'returned'},{status:'pending'}]}]),1);
 assert.equal(pendingRealizationCount([{...order,realizations:[{status:'waiting_warehouse'}]},{...order,id:'b',realizations:[{status:'approved'}]}]),0);
 assert.equal(pendingRealizationCount([{...order,realizations:[{status:'pending'}]},{...order,id:'b',realizations:[{status:'pending'}]}]),2);
});
