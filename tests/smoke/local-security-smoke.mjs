import assert from 'node:assert/strict';
const base=process.env.TESTER_UI_URL??'http://localhost:5173';
for(const path of ['/.local-data/tester.sqlite','/.local-data/tester.sqlite-wal','/.env.retail.local','/%2elocal-data/tester.sqlite','/server/workspace.ts']){
 const r=await fetch(base+path);
 await r.body?.cancel();
 assert.ok([403,404].includes(r.status),path+' should not be publicly served, received '+r.status);
}
console.log('Private files blocked');

const request=async(path,method,status,payload,headers={})=>{
 const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-Workspace-Client':'tester',Origin:base,...headers},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 assert.equal(r.status,status,method+' '+path);
 assert.equal(r.headers.get('cache-control'),'no-store');
 return r.json();
};
const before=await request('/api/workspace','GET',200);
await request('/api/workspace','GET',403,undefined,{Origin:'http://localhost:9999'});
await request('/api/workspace','PUT',403,before,{'Content-Type':'application/json-not-json'});
await request('/api/workspace','PUT',403,before,{'X-Workspace-Client':'invalid'});
await request('/api/workspace','PUT',409,{...before,revision:before.revision-1});
await request('/api/workspace/restore','POST',400,{revision:before.revision,name:'../tester.sqlite'});
assert.deepEqual(await request('/api/workspace','GET',200),before);
console.log('Origin, client, media type, stale revision, and traversal checks passed; no data changes');
if(process.env.TESTER_ISOLATED_BACKUP_TEST==='1'){
 assert.equal(new URL(base).port,'5174','Restore test requires isolated port 5174');
 const manual=await request('/api/workspace/backup','POST',200,{});
 assert.match(manual.name,/^manual-/);
 const backups=await request('/api/workspace/backups','GET',200);
 assert.ok(backups.names.includes(manual.name));
 const result=await request('/api/workspace/restore','POST',200,{revision:before.revision,name:manual.name});
 assert.equal(result.revision,before.revision+1);
 assert.deepEqual(result.state,before.state);
 assert.deepEqual(await request('/api/workspace','GET',200),result);
 assert.ok((await request('/api/workspace/backups','GET',200)).names.some(n=>n.startsWith('safety-')&&!backups.names.includes(n)));
 console.log('Isolated manual backup, restore, and safety backup passed');
}
