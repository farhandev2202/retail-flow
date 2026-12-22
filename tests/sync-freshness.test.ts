import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canAutoRefreshQueue,canAutoSyncWorkspace,isStale,STALE_AFTER_MS} from '../src/utils/syncFreshness.ts';
test('stale indicator uses the agreed freshness threshold',()=>{
 assert.equal(isStale(0,1000),true);
 assert.equal(isStale(1000,1000+STALE_AFTER_MS),false);
 assert.equal(isStale(1000,1000+STALE_AFTER_MS+1),true);
});
test('workspace auto sync only runs when idle without pending local edits',()=>{
 assert.equal(canAutoSyncWorkspace({busy:false,pending:false,mode:'ready'}),true);
 assert.equal(canAutoSyncWorkspace({busy:true,pending:false,mode:'ready'}),false);
 assert.equal(canAutoSyncWorkspace({busy:false,pending:true,mode:'ready'}),false);
 assert.equal(canAutoSyncWorkspace({busy:false,pending:false,mode:'saving'}),false);
 assert.equal(canAutoSyncWorkspace({busy:false,pending:false,mode:'conflict'}),false);
});
test('queue auto refresh never runs while a check or realization is open',()=>{
 const base={checking:false,busy:false,active:false,realizationBusy:false,realizationActive:false};
 assert.equal(canAutoRefreshQueue(base),true);
 for(const key of ['checking','busy','active','realizationBusy','realizationActive'] as const){
  assert.equal(canAutoRefreshQueue({...base,[key]:true}),false);
 }
});
