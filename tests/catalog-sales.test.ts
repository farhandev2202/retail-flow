import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeSales,validateRetailPeriod} from '../server/retail-read.ts';
test('sales quantities use aggregate base quantity, distinguish invalid data from no sales',()=>{
 const rows=[{code:'001',sold:'24',invalid:'0'},{code:'002',sold:'2.5',invalid:'0'},{code:'003',sold:'12',invalid:'1'},{code:'004',sold:null,invalid:'0'},{code:'005',sold:'-1',invalid:'0'}];
 assert.deepEqual(summarizeSales(rows),[{code:'001',qty:24},{code:'002',qty:2.5},{code:'003',qty:null},{code:'004',qty:null},{code:'005',qty:-1}]);
});
test('date range is inclusive, bounded and rejects malformed input',()=>{
 assert.equal(validateRetailPeriod('2026-12-16','2026-12-16'),1);
 assert.equal(validateRetailPeriod('2026-12-01','2026-12-16'),16);
 for(const [from,to] of [['2026-12-17','2026-12-16'],['2026-02-30','2026-03-01'],['2025-01-01','2026-12-16'],["2026-12-01' OR 1=1",'2026-12-16']])assert.throws(()=>validateRetailPeriod(from,to));
});
