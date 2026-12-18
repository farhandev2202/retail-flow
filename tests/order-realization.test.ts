import test from 'node:test';
import assert from 'node:assert/strict';
import type {PurchaseOrder} from '../src/types/inventory.ts';
import {originalOrderSnapshot} from '../src/utils/orderRealization.ts';
import {reviseSentOrder} from '../src/utils/orderRevision.ts';

const order:PurchaseOrder={id:'1',poNumber:'PO-1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-18',expectedDate:'2026-12-19',includeTax:false,discount:1000,notes:'',items:[{productId:'a',sku:'A',barcode:'A',name:'A',unit:'BOX',baseUnit:'PCS',unitFactor:10,orderedQty:10,unitPrice:50000},{productId:'b',sku:'B',barcode:'B',name:'B',unit:'PCS',orderedQty:50,unitPrice:6000}]};
test('original snapshot retains removed items and initial nominal across revisions',()=>{
 const revised=reviseSentOrder(order,{lines:[{productId:'a',baseQty:80,basePrice:5000},{productId:'b',baseQty:0,basePrice:6000}],discount:0,taxAmount:0,reason:'Unavailable'});
 const again=reviseSentOrder(revised,{lines:[{productId:'a',baseQty:70,basePrice:5100}],discount:0,taxAmount:0,reason:'Correction'});
 const initial=originalOrderSnapshot(again)!;
 assert.equal(initial.total,799000);
 assert.equal(initial.items.length,2);
 assert.equal(initial.items[0].baseQty,100);
 initial.items[0].baseQty=1;
 assert.equal(originalOrderSnapshot(again)!.items[0].baseQty,100);
});
test('draft has no sent baseline; unchanged sent order uses its existing items',()=>{
 assert.equal(originalOrderSnapshot({...order,status:'draft'}),null);
 assert.equal(originalOrderSnapshot(order)!.total,799000);
});
import {validateRealizationLines} from '../src/utils/realizationReceipt.ts';
import type {Product} from '../src/types/inventory.ts';
const extra:Product={id:'c',sku:'C',barcode:'C',name:'Strawberry',category:'Snack',unit:'PCS',buyPrice:5000,stock:0,minStock:0,maxStock:10,defaultSupplierId:'s'};
const checks=[{productId:'a',goodBase:80,damagedBase:0,basePrice:5000,reason:'Kosong'},{productId:'b',goodBase:50,damagedBase:0,basePrice:6000,reason:''},{productId:'c',goodBase:30,damagedBase:0,basePrice:5000,reason:'Penawaran sales'}];
test('realization validates extra SKU and shortage without modifying original order',()=>{
 const before=structuredClone(order);
 const result=validateRealizationLines(order,[extra],checks);
 assert.equal(result.subtotal,850000);
 assert.equal(result.lines[2].expectedBase,0);
 assert.deepEqual(order,before);
});
test('realization rejects unknown SKU, missing reason, duplicate and fractional quantity',()=>{
 assert.throws(()=>validateRealizationLines(order,[],checks));
 assert.throws(()=>validateRealizationLines(order,[extra],[{...checks[0],reason:''},...checks.slice(1)]));
 assert.throws(()=>validateRealizationLines(order,[extra],[...checks,checks[2]]));
 assert.throws(()=>validateRealizationLines(order,[extra],[{...checks[0],goodBase:1.5},...checks.slice(1)]));
 assert.throws(()=>validateRealizationLines(order,[extra],checks.slice(1)));
});

test('price variance requires an explicit reason even when quantity matches',()=>{
 assert.throws(()=>validateRealizationLines(order,[extra],[checks[0],{...checks[1],basePrice:6100},checks[2]]),/Alasan/);
});
