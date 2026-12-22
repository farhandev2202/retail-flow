import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bootstrapWarehouseQueue} from '../src/utils/warehouseSession.ts';
test('warehouse bootstrap opens valid session, treats 401 as login and network as retry',async()=>{
 assert.deepEqual(await bootstrapWarehouseQueue(async()=>({revision:1})),{ok:true,queue:{revision:1}});
 assert.deepEqual(await bootstrapWarehouseQueue(async()=>{throw Object.assign(new Error('unauthorized'),{status:401});}),{ok:false,reason:'expired',message:''});
 const net=await bootstrapWarehouseQueue(async()=>{throw new TypeError('fetch failed');});
 assert.equal(net.ok,false);if(!net.ok)assert.equal(net.reason,'retry');
 const server=await bootstrapWarehouseQueue(async()=>{throw Object.assign(new Error('server'),{status:500});});
 assert.equal(server.ok,false);if(!server.ok)assert.equal(server.reason,'retry');
});
