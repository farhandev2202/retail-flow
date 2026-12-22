import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendStock,validStockParameters,stockWindow,researchCoverage,isDeadStockRow,defaultStockParameters,researchUnitOptions,formatResearchQuantity,formatDailySales} from '../src/utils/minMaxAnalysis.ts';
import {validWorkspace,createWorkspaceStore} from '../server/workspace.ts';
import {transactionsOnly} from '../src/utils/liveCatalog.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const row={code:'p',name:'Barang',barcode:'123',supplierCode:'s',supplier:'Supplier',unit:'PCS',buyUnit:'PCS',units:{PCS:1},shop:15,warehouse:30,stock:45,min:20,max:70,price:5000,sales:{7:70,30:300,90:900,365:3650},salesDays:{7:7,30:15,90:60,365:200},fractional:0,invalidSales:0,purchaseQty:420,purchaseDays:3,firstPurchase:'2026-10-01',lastPurchase:'2026-10-15',purchaseInterval:7,invalidPurchase:0,returnsSold:0,returnsBought:0,mutations:0,corrections:0};
test('stock target and top up use calendar days, supplier parameters, and open PO; history is not lead time',()=>{
 const r=recommendStock(row,30,{leadDays:3,cycleDays:7,safetyDays:2},10,true);
 assert.equal(r.min,50);assert.equal(r.max,120);assert.equal(r.order,65);assert.equal(r.capital,325000);
 assert.equal(recommendStock(row,30,defaultStockParameters,200,true).order,0);
 assert.equal(recommendStock({...row,salesDays:{...row.salesDays,30:1}},30,defaultStockParameters,0,true).min,null);
 for(const bad of [{...row,unit:'KG'},{...row,fractional:1},{...row,invalidSales:1},{...row,stock:null},{...row,sales:{...row.sales,30:0}}])assert.equal(recommendStock(bad,30,defaultStockParameters,0,true).min,null);
 assert.equal(recommendStock(row,30,defaultStockParameters,0,false).min,null);
 assert.equal(stockWindow('2026-12-08',30),'2026-11-09');
});
test('parameters are validated and survive SQLite backup restore projection',()=>{
 const parameters=[{supplierCode:'s',leadDays:3,cycleDays:14,safetyDays:2}];
 assert.ok(validStockParameters(parameters));assert.ok(!validStockParameters([...parameters,...parameters]));assert.ok(!validStockParameters([{...parameters[0],cycleDays:0}]));assert.ok(!validStockParameters([{...parameters[0],leadDays:1.2}]));
 const state={products:[],orders:[],stockParameters:parameters};assert.ok(validWorkspace(state));assert.deepEqual(transactionsOnly(state).stockParameters,parameters);
 const dir=mkdtempSync(join(tmpdir(),'tester-minmax-')),db=createWorkspaceStore(join(dir,'db.sqlite'));
 try{db.save(0,state);db.backup(join(dir,'backup.sqlite'));db.save(1,{...state,stockParameters:[]});db.restore(2,join(dir,'backup.sqlite'),join(dir,'safety.sqlite'),transactionsOnly);assert.deepEqual(db.read().state.stockParameters,parameters);}finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('research displays only actual master units and converts without changing base quantities',()=>{
 const source={unit:'PCS',units:{PCS:1,PAK:20,DUS:240,BOX:0,INVALID:NaN}};
 assert.deepEqual(researchUnitOptions(source),[{unit:'PCS',factor:1},{unit:'PAK',factor:20},{unit:'DUS',factor:240}]);
 assert.deepEqual(researchUnitOptions({unit:'KG',units:{KG:1,GRAM:0.001}}),[{unit:'KG',factor:1},{unit:'GRAM',factor:0.001}]);
 assert.deepEqual(researchUnitOptions({unit:'PCS',units:{PCS:2,PAK:20}}),[]);
 assert.equal(formatResearchQuantity(745,20),'37,25');
 assert.equal(formatResearchQuantity(100,20),'5');
 assert.equal(formatResearchQuantity(1,240),'≈0,004');
 assert.equal(formatResearchQuantity(null,20),'-');
 assert.equal(formatResearchQuantity(0,20),'0');
 assert.equal(formatResearchQuantity(5,0),'-');
 assert.equal(formatResearchQuantity(0.5,0.001),'500');
});
test('research coverage measures calendar data range and dead filter needs full valid coverage',()=>{
 assert.equal(researchCoverage('2026-12-31',30,'2026-01-01'),30);
 assert.equal(researchCoverage('2026-12-31',30,'2026-12-11'),21);
 assert.equal(researchCoverage('2026-12-31',30,null),0);
 assert.equal(researchCoverage('2026-12-31',30,'2027-01-01'),0);
 const dead={...row,sales:{...row.sales,90:0}};
 assert.equal(isDeadStockRow(dead,90),true);
 assert.equal(isDeadStockRow(dead,89),false);
 assert.equal(isDeadStockRow({...dead,invalidSales:1},90),false);
 assert.equal(isDeadStockRow({...dead,stock:0},90),false);
});
test('daily sales display has at most two decimals and never hides positive slow-moving demand',()=>{
 assert.equal(formatDailySales(8835/365),'24,21');
 assert.equal(formatDailySales(595/30),'19,83');
 assert.equal(formatDailySales(1),'1');
 assert.equal(formatDailySales(1/365),'<0,01');
 assert.equal(formatDailySales(0),'0');
 assert.equal(formatDailySales(100/365,20),'0,01');
 assert.equal(formatDailySales(null),'-');
 assert.equal(formatDailySales(NaN),'-');
 assert.equal(formatDailySales(10,0),'-');
 assert.equal(formatDailySales(-1),'-');
 const r=recommendStock({...row,sales:{...row.sales,365:8835}},365,defaultStockParameters,0,true);
 assert.equal(r.avg,8835/365);
 assert.equal(r.max,Math.ceil(8835/365*12));
});