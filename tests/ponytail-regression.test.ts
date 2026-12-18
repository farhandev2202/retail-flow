import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeRetail} from '../server/retail-read.ts';
import {liveCatalog,validateDraftMaster} from '../src/utils/liveCatalog.ts';
import {makeOrderItem} from '../src/utils/units.ts';
import {scanUnit} from '../src/utils/receivingUnits.ts';
import {jakartaDate,validDate} from '../src/utils/dates.ts';
import {openOrderIndex,indexedOpenQuantity,recommendedFromOpen,recommendedQuantity} from '../src/utils/workflow.ts';
const raw={code:'A',barcode:'001',barcode2:'002',barcode3:'003',barcode4:'',name:'Barang',supplierCode:'S',supplier:'Supplier',unit:'PCS',factor:'1',unit2:'BOX',factor2:'12',unit3:'PACK',factor3:'6',unit4:'DUS',factor4:'24',buyUnit:'BOX',shop:'3',warehouse:'1',min:'10',max:'30',price:'100'};
const product=()=>liveCatalog(summarizeRetail([raw],[],1).rows,'2026-12-16').products[0];
test('alternate barcode follows its unit, empty barcode is not invented',()=>{
 const p=product(),i=makeOrderItem(p,2,'BOX');
 assert.equal(i.barcode,'002');
 assert.equal(scanUnit([i],'003',{}).factor,6);
 assert.equal(scanUnit([i],'001',{}).factor,1);
 assert.equal(i.receivingUnits.find(u=>u.unit==='DUS').barcode,undefined);
 const conflict=makeOrderItem(product(),1,'BOX');
 assert.throws(()=>scanUnit([i,{...conflict,productId:'other'}],'002',{}));
});
test('snapshot validates name and every unit and barcode, but keeps negotiated price',()=>{
 const p=product(),i=makeOrderItem(p,1,'BOX');
 assert.doesNotThrow(()=>validateDraftMaster([{...i,unitPrice:1234}],[p]));
 for(const bad of [{...i,name:'wrong'},{...i,barcode:'001'},{...i,receivingUnits:[...i.receivingUnits,{unit:'FAKE',factor:2}]},{...i,receivingUnits:i.receivingUnits.map(u=>u.unit==='PACK'?{...u,barcode:'999'}:u)},{...i,receivingUnits:undefined}])assert.throws(()=>validateDraftMaster([bad],[p]));
});
test('Jakarta date at midnight and year boundary',()=>{
 assert.equal(jakartaDate(0,new Date('2026-12-16T00:30:00+07:00')),'2026-12-16');
 assert.equal(jakartaDate(2,new Date('2026-12-31T23:59:00+07:00')),'2027-01-02');
 assert.equal(validDate('2026-02-29'),false);assert.equal(validDate('2028-02-29'),true);
});
test('indexed reservation agrees with existing logic including partial and mismatched units',()=>{
 const p=product(),i=makeOrderItem(p,1,'BOX');
 const orders=[{id:'a',status:'draft',items:[i]},{id:'b',status:'partial',items:[{...i,receivedGoodQty:6/12,damagedQty:1/12}]},{id:'c',status:'completed',items:[i]},{id:'d',status:'sent',items:[{...i,baseUnit:'KG'}]}];
 for(const exclude of [undefined,'a','b']){
  const qty=indexedOpenQuantity(p,openOrderIndex(orders,exclude));
  assert.equal(qty,exclude==='a'?5:exclude==='b'?12:17);
  assert.equal(recommendedFromOpen(p,qty),recommendedQuantity(p,orders,exclude));
 }
});
