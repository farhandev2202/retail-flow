import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createResearchCache} from '../server/research-cache.ts';
import {createWorkspaceHandler} from '../server/vite-workspace.ts';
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
test('cached research is returned stale when MySQL is unavailable',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'research-stale-'));
 const keys=['TESTER_RETAIL_CLI','TESTER_RETAIL_HOST','TESTER_RETAIL_PORT','TESTER_RETAIL_DATABASE','TESTER_RETAIL_USER','TESTER_RETAIL_PASSWORD'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const report={asOf:'2026-12-08',at:'2026-12-09T00:00:00Z',rows:[],coverage:{7:7,30:30,90:90,365:365},latestSale:'2026-12-09',latestPurchase:null} satisfies StockResearchReport;
 const cache=createResearchCache(join(dir,'tester.sqlite'));
 await cache.refresh(async()=>report);cache.close();
 for(const k of keys)delete process.env[k];
 const handler=createWorkspaceHandler(dir);
 const server=createServer((req,res)=>handler.middleware(req,res,()=>{res.statusCode=404;res.end();}));
 try{
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const response=await fetch('http://127.0.0.1:'+address.port+'/api/retail/minmax-cache');
  assert.equal(response.status,200);
  const data=await response.json() as StockResearchReport;
  assert.equal(data.stale,true);
  assert.match(data.warning??'',/Master MySQL/);
 }finally{
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  handler.close();
  for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
  rmSync(dir,{recursive:true,force:true});
 }
});