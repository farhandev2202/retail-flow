import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveCatalog,validateDraftMaster} from '../src/utils/liveCatalog.ts';
import {defaultPurchaseUnit,changeOrderUnit} from '../src/utils/units.ts';
import {recommendedQuantity,openOrderQuantity,overlappingOrders} from '../src/utils/workflow.ts';
import {makeOrderItem} from '../src/utils/units.ts';
import {incrementScanCheck} from '../src/utils/receivingUnits.ts';
const row={code:'A',barcode:'001',name:'Barang',supplierCode:'S',supplier:'Supplier',unit:'PCS',buyUnit:'DUS',units:{PCS:1,DUS:12},shop:3,warehouse:1,stock:4,min:10,max:30,price:100};
const p=liveCatalog([row],'2026-12-16T00:00:00Z').products[0];
const i=makeOrderItem(p,1,'DUS');
const draft={id:'o',poNumber:'PO1',status:'draft',items:[i]};
test('default purchase unit uses valid MySQL unit and falls back to base',()=>{
 assert.equal(defaultPurchaseUnit(p),'DUS');
 assert.equal(defaultPurchaseUnit(liveCatalog([{...row,buyUnit:'bad'}],'2026-12-16').products[0]),'PCS');
 assert.equal(defaultPurchaseUnit(liveCatalog([{...row,units:{PCS:1,DUS:1.5}}],'2026-12-16').products[0]),'PCS');
});
test('draft reservation reduces recommended purchases and reports overlapping PO',()=>{
 assert.equal(openOrderQuantity(p,[draft]),12);
 assert.equal(recommendedQuantity(p,[draft]),14);
 assert.equal(recommendedQuantity(p,[draft],'o'),26);
 assert.deepEqual(overlappingOrders([i],[draft]).map(x=>x.id),['o']);
 assert.deepEqual(overlappingOrders([i],[draft],'o'),[]);
});
test('unit conversion preserves exact count and negotiated price',()=>{
 const changed=changeOrderUnit(p,{...i,unitPrice:1320},'PCS');
 assert.equal(changed.orderedQty,12);assert.equal(changed.unitPrice,110);
 assert.throws(()=>changeOrderUnit(p,{...changed,orderedQty:11},'DUS'));
 assert.throws(()=>changeOrderUnit(p,{...i,unitPrice:1301},'PCS'));
});
test('send validates current unit conversion and master identity but does not overwrite negotiated price',()=>{
 assert.doesNotThrow(()=>validateDraftMaster([i],[{...p,stock:9,buyPrice:120}]));
 assert.throws(()=>validateDraftMaster([i],[{...p,purchaseUnits:[{unit:'DUS',factor:24}]}]));
 assert.throws(()=>validateDraftMaster([i],[]));
});
test('consecutive scans accumulate correctly and never exceed remaining PO',()=>{
 let c={goodQty:0,damagedQty:0,note:'',touched:false};
 for(let n=0;n<12;n++)c=incrementScanCheck(i,c,1);
 assert.equal(c.goodQty,12);assert.throws(()=>incrementScanCheck(i,c,1));
});
