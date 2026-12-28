import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendedFromOpen} from '../src/utils/workflow.ts';
import {recommendedPurchaseUnit,suggestionForUnit} from '../src/utils/units.ts';
const p={id:'p',sku:'P',barcode:'001',name:'Barang',unit:'PCS',buyPrice:100,stock:8,minStock:12,maxStock:36,defaultSupplierId:'s',preferredPurchaseUnit:'PACK',purchaseUnits:[{unit:'PACK',factor:12}]};
test('min/max recommendation uses preferred purchase unit and rounds positive shortage to at least one package',()=>{
 for(const [stock,open,need,unit,qty] of [[8,0,28,'PACK',2],[12,0,24,'PACK',2],[13,0,23,'PACK',2],[8,4,24,'PACK',2],[8,5,23,'PACK',2],[31,0,5,'PACK',1],[36,0,0,'PACK',0],[40,0,0,'PACK',0],[1,0,11,'PACK',1]]){
  const product={...p,stock,...(stock===1?{minStock:2,maxStock:12}:{})};
  assert.equal(recommendedFromOpen(product,open),need);
  assert.equal(recommendedPurchaseUnit(product,need),unit);
  assert.equal(suggestionForUnit(product,need,unit),qty);
 }
 assert.equal(recommendedFromOpen({...p,manualOrder:true},0),0);
 assert.equal(recommendedFromOpen({...p,minStock:0,maxStock:0,stock:0},0),0);
 assert.equal(recommendedFromOpen({...p,maxStock:5},0),0);
});

test('changing order unit recomputes from target shortage with a minimum of one package',()=>{
 const product={...p,purchaseUnits:[{unit:'PACK',factor:6},{unit:'BOX',factor:12},{unit:'DUS',factor:24}]};
 const need=25;
 for(const [unit,qty] of [['PCS',25],['PACK',4],['BOX',2],['DUS',1]])assert.equal(suggestionForUnit(product,need,unit),qty);
 assert.equal(suggestionForUnit(product,5,'BOX'),1);
 assert.equal(suggestionForUnit(product,0,'BOX'),0);
});

test('package rounding never rounds up at the half boundary and returns one package for small positive shortage',()=>{
 const product={...p,purchaseUnits:[{unit:'PAK',factor:20}]};
 for(const [need,qty] of [[0,0],[5,1],[10,1],[11,1],[65,3],[70,3],[71,4],[75,4],[80,4],[90,4],[95,5]])assert.equal(suggestionForUnit(product,need,'PAK'),qty,String(need));
 assert.equal(suggestionForUnit(product,75,'PCS'),75);
});
