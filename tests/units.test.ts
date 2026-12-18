import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeOrderItem, unitOptions, orderBaseQuantity, suggestionForUnit} from '../src/utils/units.ts';
import {groupSelectedOrderItems,incomingQuantity} from '../src/utils/workflow.ts';
import {applyReceipt,correctReceiptQuantity} from '../src/utils/operations.ts';
const p={id:'p',sku:'P',barcode:'001',name:'Barang',category:'Snack',unit:'pcs',buyPrice:100,stock:5,minStock:10,maxStock:50,defaultSupplierId:'s',purchaseUnits:[{unit:'box',factor:12,barcode:'002'},{unit:'pack',factor:6}]};
test('order units retain factor and barcode; recommendation rounds up above half a package',()=>{
 assert.equal(suggestionForUnit(p,45,'box'),4);
 const i=makeOrderItem(p,2,'box');
 assert.equal(i.unitPrice,1200);assert.equal(i.barcode,'002');assert.equal(i.baseUnit,'pcs');assert.equal(orderBaseQuantity(i),24);
 assert.equal(makeOrderItem(p,1,'pack').barcode,'001');
 assert.throws(()=>makeOrderItem(p,2,'unknown'));
 assert.equal(unitOptions({...p,purchaseUnits:[{unit:'box',factor:12},{unit:'box',factor:24}]}).length,1);
 assert.equal(groupSelectedOrderItems([p],[{productId:'p',qty:2,unit:'box'}]).get('s')[0].unitFactor,12);
});
test('incoming, receipt and correction convert purchase unit into base stock',()=>{
 const i=makeOrderItem(p,2,'box');
 const o={id:'o',poNumber:'P1',supplierId:'s',supplierName:'S',status:'sent',createdAt:'2026-12-14',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[i]};
 assert.equal(incomingQuantity(p,[o]),24);
 const r=applyReceipt(o,[{...i,receivedGoodQty:1,damagedQty:0}],{checkedBy:'A',deliveryNoteNo:'SJ1',summaryNote:''});
 assert.equal(r.stockDelta.get('p'),12);assert.equal(incomingQuantity(p,[r.order]),12);
 assert.equal(correctReceiptQuantity(r.order,'p',0,'Salah hitung').stockDelta.get('p'),-12);
 assert.throws(()=>applyReceipt(o,[{...i,unitFactor:24,receivedGoodQty:1,damagedQty:0}],{checkedBy:'A',deliveryNoteNo:'SJ2',summaryNote:''}));
});
