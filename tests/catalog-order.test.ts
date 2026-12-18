import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSelectedOrderItems } from '../src/utils/workflow.ts';
const a = {id:'a',sku:'A',barcode:'001',name:'Barang A',category:'Snack',unit:'pcs',buyPrice:100,stock:20,minStock:10,maxStock:30,defaultSupplierId:'s1'};
const b = {...a,id:'b',sku:'B',barcode:'002',defaultSupplierId:'s2',unit:'box'};
test('manual quantities are preserved even when stock is safe, grouped by supplier', () => {
  const groups=groupSelectedOrderItems([a,b],[{productId:'a',qty:7},{productId:'b',qty:3}]);
  assert.equal(groups.get('s1')[0].orderedQty,7);
  assert.equal(groups.get('s2')[0].orderedQty,3);
  assert.equal(groups.get('s2')[0].unit,'box');
});
test('invalid quantities, unknown products and duplicate selections are rejected', () => {
  for (const qty of [0,-1,1.5,NaN,Infinity]) assert.throws(()=>groupSelectedOrderItems([a],[{productId:'a',qty}]));
  assert.throws(()=>groupSelectedOrderItems([a],[{productId:'missing',qty:1}]));
  assert.throws(()=>groupSelectedOrderItems([a],[{productId:'a',qty:1},{productId:'a',qty:2}]));
  assert.throws(()=>groupSelectedOrderItems([a],[]));
});
