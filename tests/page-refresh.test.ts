import {test} from 'node:test';
import assert from 'node:assert/strict';
import { validateCurrentSelection } from '../src/utils/liveCatalog.ts';
const p={id:'retail:A',name:'Barang',sku:'A',barcode:'001',unit:'pcs',stock:10,minStock:2,maxStock:20,buyPrice:100,defaultSupplierId:'retail:S',purchaseUnits:[{unit:'box',factor:12}]};
test('unchanged selected master is accepted, changes to other products are irrelevant',()=>{
 assert.doesNotThrow(()=>validateCurrentSelection([p],[{...p,retail:{syncedAt:'new'}}],['retail:A']));
});
test('selected stock, price, supplier, name, barcode and unit conversion changes are rejected',()=>{
 for(const change of [{stock:9},{buyPrice:101},{defaultSupplierId:'retail:T'},{name:'Baru'},{barcode:'002'},{purchaseUnits:[{unit:'box',factor:24}]},{minStock:3}]) {
  assert.throws(()=>validateCurrentSelection([p],[{...p,...change}],['retail:A']),/muat ulang/i);
 }
 assert.throws(()=>validateCurrentSelection([p],[],['retail:A']),/muat ulang/i);
});
