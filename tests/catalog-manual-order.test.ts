import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveCatalog,validateDraftMaster} from '../src/utils/liveCatalog.ts';
import {catalogSuppliers} from '../src/utils/retailSync.ts';
import {recommendedQuantity,groupSelectedOrderItems} from '../src/utils/workflow.ts';
const row={code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'PCS',units:{PCS:1,BOX:12},buyUnit:'BOX',shop:5,warehouse:10,stock:15,min:20,max:30,price:100};
test('stock exceptions remain orderable manually without altering stock or suggesting quantities',()=>{
 const p=liveCatalog([{...row,shop:-2.5,stock:7.5}],'2026-12-16').products[0];
 assert.equal(p.stock,7.5);assert.equal(p.retail.shop,-2.5);assert.equal(recommendedQuantity(p,[]),0);
 const item=groupSelectedOrderItems([p],[{productId:p.id,qty:2,unit:'PCS'}]).get(p.defaultSupplierId)[0];
 assert.doesNotThrow(()=>validateDraftMaster([item],[p]));
});
test('missing supplier requires explicit existing supplier and can be grouped manually',()=>{
 const products=liveCatalog([row,{...row,code:'002',barcode:'002',supplier:null,supplierCode:null}],'2026-12-16').products;
 const p=products[1],suppliers=catalogSuppliers(products,[]);
 assert.equal(p.defaultSupplierId,'');assert.equal(suppliers.length,1);
 assert.throws(()=>groupSelectedOrderItems(products,[{productId:p.id,qty:1}]));
 assert.throws(()=>groupSelectedOrderItems(products,[{productId:p.id,qty:1,supplierId:'fake'}]));
 const result=groupSelectedOrderItems(products,[{productId:p.id,qty:1,supplierId:suppliers[0].id}]);
 assert.equal(result.get(suppliers[0].id)[0].productId,p.id);
 assert.equal(recommendedQuantity(p,[]),0);
});
test('missing conversion permits only the named master unit without alternate conversion',()=>{
 const p=liveCatalog([{...row,units:{},unit:'GTG',buyUnit:'GTG'}],'2026-12-16').products[0];
 assert.equal(p.manualOrder,true);assert.deepEqual(p.purchaseUnits,[]);
 const item=groupSelectedOrderItems([p],[{productId:p.id,qty:2}]).get(p.defaultSupplierId)[0];
 assert.equal(item.unit,'GTG');assert.equal(item.unitFactor,1);assert.doesNotThrow(()=>validateDraftMaster([item],[p]));
 assert.throws(()=>groupSelectedOrderItems([p],[{productId:p.id,qty:1,unit:'BOX'}]));
});
