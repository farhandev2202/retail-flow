import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createResearchCache} from '../server/research-cache.ts';
import type {StockResearchReport} from '../src/utils/minMaxAnalysis.ts';
test('cache persists, coalesces refresh, retains previous report on failure',async()=>{
 const report={asOf:'2026-12-08',at:'2026-12-09T00:00:00Z',rows:[],coverage:{7:7,30:30,90:90,365:365},latestSale:'2026-12-09',latestPurchase:null} satisfies StockResearchReport;
 const c=createResearchCache(':memory:');let calls=0;
 try{
 assert.equal(c.read(),null);
 const a=c.refresh(async()=>{calls++;return report}),b=c.refresh(async()=>{calls++;return report});
 await Promise.all([a,b]);assert.equal(calls,1);assert.deepEqual(c.read(),report);
 await assert.rejects(c.refresh(async()=>{throw Error('offline')}));
 assert.deepEqual(c.read(),report);
 }finally{c.close();}
});