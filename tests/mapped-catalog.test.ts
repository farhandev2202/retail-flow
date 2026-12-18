import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveCatalog} from '../src/utils/liveCatalog.ts';
const row={code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'pcs',units:{pcs:1,box:12},buyUnit:'box',shop:5,warehouse:10,stock:15,min:5,max:30,price:100};
test('catalog always uses fresh master data, without local overrides or tombstones',()=>{
 const a=liveCatalog([row],'2026-12-14').products[0];
 const b=liveCatalog([{...row,name:'Kopi baru',shop:7,stock:17,price:120}],'2026-12-15').products[0];
 assert.equal(a.stock,15);assert.equal(b.stock,17);assert.equal(b.name,'Kopi baru');assert.equal(b.buyPrice,120);
 assert.deepEqual(liveCatalog([],'2026-12-16').products,[]);
});
test('duplicate primary barcode and SKU are rejected without losing the first valid row',()=>{
 const result=liveCatalog([row,{...row,code:'002'},{...row,barcode:'003'}],'2026-12-14');
 assert.equal(result.products.length,1);assert.equal(result.skipped.length,2);
});
