import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomingQuantity, recommendedQuantity, groupSelectedOrderItems } from '../src/utils/workflow.ts';
import {scanUnit,incrementScanCheck} from '../src/utils/receivingUnits.ts';
import {applyReceipt} from '../src/utils/operations.ts';
const product = { id: 'p', sku: 'P', barcode: '001', name: 'Barang', category: 'Snack', unit: 'box', buyPrice: 100, stock: 4, minStock: 10, maxStock: 30, defaultSupplierId: 's' };
const item = { productId: 'p', sku: 'P', barcode: '001', name: 'Barang', unit: 'box', unitPrice: 100, orderedQty: 8 };
const sent = { id: 'o', status: 'sent', items: [item] };
test('incoming only counts open, matching units', () => {
 assert.equal(incomingQuantity(product, [sent, {...sent, status:'draft'}, {...sent, status:'completed'}, {...sent, items:[{...item,unit:'pcs'}]}]), 8);
 assert.equal(recommendedQuantity(product, [sent]), 18);
 assert.equal(recommendedQuantity(product, []), 26);
});
test('explicit draft selection groups suppliers and rejects duplicate or zero quantity', () => {
 const p2 = {...product, id:'p2', barcode:'002', defaultSupplierId:'s2'};
 const groups=groupSelectedOrderItems([product,p2],[{productId:'p',qty:26},{productId:'p2',qty:2}]);
 assert.equal(groups.size,2);assert.equal(groups.get('s')[0].orderedQty,26);
 assert.throws(()=>groupSelectedOrderItems([product],[{productId:'p',qty:1},{productId:'p',qty:2}]));
 assert.throws(()=>groupSelectedOrderItems([product],[{productId:'p',qty:0}]));
});
test('scanner uses exact barcode or SKU and rejects excess',()=>{
 assert.equal(scanUnit([item],'001',{}).productId,'p');
 assert.throws(()=>scanUnit([item],'Barang',{}));
 assert.throws(()=>incrementScanCheck(item,{goodQty:7,damagedQty:1,touched:true},1));
});
test('receipt rejects duplicate posting, invalid quantity, missing rows and changed metadata',()=>{
 const checked={...item,receivedGoodQty:4,damagedQty:1};
 const meta={checkedBy:'A',deliveryNoteNo:'SJ1',summaryNote:''};
 assert.equal(applyReceipt(sent,[checked],meta).order.status,'partial');
 for(const [o,lines] of [[{...sent,status:'completed'},[checked]],[sent,[{...checked,receivedGoodQty:8}]],[sent,[{...checked,receivedGoodQty:1.5}]],[sent,[{...checked,orderedQty:100}]],[sent,[]]])assert.throws(()=>applyReceipt(o,lines,meta));
});
