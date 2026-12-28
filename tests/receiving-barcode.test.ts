import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeOrderItem} from '../src/utils/units.ts';
import {withLiveReceivingBarcode,receivingBarcode,scanUnit} from '../src/utils/receivingUnits.ts';
const product={id:'retail:2004058',sku:'2004058',barcode:'8886008101091',name:'AQUA 1.5L',unit:'PCS',buyPrice:4500,purchaseUnits:[{unit:'DUS',factor:12}]};
const legacy={productId:product.id,sku:product.sku,barcode:product.sku,name:product.name,unit:'DUS',baseUnit:'PCS',unitFactor:12,unitPrice:54000,orderedQty:1};
test('new package orders retain genuine barcode, never substitute SKU',()=>{
 const item=makeOrderItem(product,1,'DUS');
 assert.equal(item.barcode,product.barcode);
 assert.equal(receivingBarcode(item),product.barcode);
 assert.equal(scanUnit([item],product.barcode,{[product.id]:'DUS'}).factor,12);
 assert.equal(scanUnit([item],product.barcode,{}).factor,1);
 assert.equal(scanUnit([item],product.sku,{[product.id]:'DUS'}).factor,12);
 assert.equal(scanUnit([item],product.sku,{[product.id]:'PCS'}).factor,1);
});
test('legacy SKU placeholder resolves from matching MySQL master without changing PO',()=>{
 assert.equal(receivingBarcode(legacy),null);
 const resolved=withLiveReceivingBarcode(legacy,product);
 assert.equal(receivingBarcode(resolved),product.barcode);
 assert.equal(scanUnit([resolved],product.barcode,{}).factor,1);
 assert.equal(scanUnit([resolved],product.sku,{}).factor,12);
 assert.equal(legacy.barcode,product.sku);
 assert.equal(resolved.barcode,legacy.barcode);
 assert.equal(receivingBarcode(withLiveReceivingBarcode(legacy,{...product,purchaseUnits:[{unit:'DUS',factor:24}]})),null);
 assert.equal(receivingBarcode(withLiveReceivingBarcode(legacy,{...product,id:'other'})),null);
});
test('existing snapshot barcode is not replaced by current master',()=>{
 const item=makeOrderItem(product,1,'DUS');
 assert.equal(receivingBarcode(withLiveReceivingBarcode(item,{...product,barcode:'999'})),product.barcode);
});
