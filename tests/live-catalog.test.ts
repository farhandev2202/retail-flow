import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCatalogLimits,liveCatalog,transactionsOnly,validateCurrentSelection} from '../src/utils/liveCatalog.ts';
const row={code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'pcs',units:{pcs:1,box:12},buyUnit:'box',shop:5,warehouse:10,stock:15,min:5,max:30,price:100};
test('live reads reflect current MySQL master, never previous local snapshot',()=>{
 const a=liveCatalog([row],'2026-12-14T09:00:00Z');
 const b=liveCatalog([{...row,stock:23,shop:13,name:'Kopi baru'}],'2026-12-14T09:01:00Z');
 assert.equal(a.products[0].stock,15);
 assert.equal(b.products[0].stock,23);
 assert.equal(b.products[0].name,'Kopi baru');
 assert.equal(b.products[0].id,a.products[0].id);
 assert.equal(b.products[0].retail.movements.length,0);
 const c=liveCatalog([{...row,stock:15.5,shop:5.5}],'2026-12-14T09:02:00Z');
 assert.equal(c.products.length,1);assert.equal(c.skipped.length,0);assert.equal(c.products[0].manualOrder,true);assert.equal(c.products[0].stock,15.5);
});
test('saved catalog limits update matching SKU and unit only',()=>{
 const products=liveCatalog([row],'2026-12-14T09:00:00Z').products;
 const next=applyCatalogLimits(products,{code:'001',unit:'pcs',expectedMin:'5',expectedMax:'30',min:'12.25',max:'60'});
 assert.equal(next[0].minStock,12.25);assert.equal(next[0].maxStock,60);
 assert.equal(applyCatalogLimits(products,{code:'001',unit:'box',expectedMin:'5',expectedMax:'30',min:'1',max:'2'})[0].minStock,5);
 assert.equal(applyCatalogLimits(products,{code:'001',unit:'pcs',expectedMin:null,expectedMax:null,min:null,max:null})[0].maxStock,30);
});
test('saved catalog limits refresh manualOrder so PO validation matches fresh MySQL data',()=>{
 const broken=liveCatalog([{...row,min:5,max:0}],'2026-12-14T09:00:00Z').products;
 assert.equal(broken[0].manualOrder,true);
 const fixed=applyCatalogLimits(broken,{code:'001',unit:'pcs',expectedMin:'5',expectedMax:'0',min:'5',max:'10'});
 const fresh=liveCatalog([{...row,min:5,max:10}],'2026-12-14T09:01:00Z').products;
 assert.equal(fixed[0].manualOrder,false);
 assert.doesNotThrow(()=>validateCurrentSelection(fixed,fresh,['retail:001']));
 const fractional=applyCatalogLimits(liveCatalog([row],'2026-12-14T09:00:00Z').products,{code:'001',unit:'pcs',expectedMin:'5',expectedMax:'30',min:'1.5',max:'10'});
 const fractionalFresh=liveCatalog([{...row,min:1.5,max:10}],'2026-12-14T09:01:00Z').products;
 assert.equal(fractional[0].manualOrder,true);
 assert.doesNotThrow(()=>validateCurrentSelection(fractional,fractionalFresh,['retail:001']));
});
test('transaction persistence strips catalog but keeps PO snapshots and receipt history',()=>{
 const p=liveCatalog([row],'2026-12-14T09:00:00Z').products;
 const orders=[{id:'po',items:[{productId:p[0].id,name:p[0].name}],receipts:[{deliveryNoteNo:'SJ1'}],invoices:[{number:'INV1'}],replacementReturns:[{id:'r1'}]}];
 assert.deepEqual(transactionsOnly({products:p,orders}),{products:[],orders});
 assert.throws(()=>transactionsOnly({products:p,orders:null}));
});
