import {test} from 'node:test';
import assert from 'node:assert/strict';
import {purchaseUnitPrice,makeOrderItem} from '../src/utils/units.ts';
import {groupSelectedOrderItems} from '../src/utils/workflow.ts';
const p={id:'p',sku:'P',barcode:'001',name:'Barang',unit:'pcs',buyPrice:2500,defaultSupplierId:'s',purchaseUnits:[{unit:'box',factor:12}]};
test('catalog reference price is identical to initial draft price for every purchase unit',()=>{
 assert.equal(purchaseUnitPrice(p,'pcs'),2500);
 assert.equal(purchaseUnitPrice(p,'box'),30000);
 assert.equal(groupSelectedOrderItems([p],[{productId:p.id,qty:3,unit:'box'}]).get('s')[0].unitPrice,30000);
 assert.equal(makeOrderItem(p,3,'box').unitPrice,purchaseUnitPrice(p,'box'));
 assert.equal(purchaseUnitPrice(p,'unknown'),null);
});
