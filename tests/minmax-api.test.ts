import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';

test('minmax API is localhost-only and isolated preview cannot write MySQL',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'retailflow-api-'));
 const previous=process.env.TESTER_DATA_DIR;process.env.TESTER_DATA_DIR=dir;
 const {localWorkspacePlugin}=await import('../server/vite-workspace.ts');
 const vite=await createServer({configFile:false,plugins:[localWorkspacePlugin()],server:{host:'127.0.0.1',port:0,strictPort:true}});
 try{
  await vite.listen();
  const address=vite.httpServer?.address();
  assert.ok(address&&typeof address!=='string');
  const origin='http://127.0.0.1:'+address.port,url=origin+'/api/retail/minmax-edit';
  assert.equal((await fetch(origin+'/config.json')).status,403);
  assert.equal((await fetch(origin+'/release/config.json')).status,403);
  const r=await fetch(url);assert.equal(r.status,200);assert.deepEqual(await r.json(),{enabled:false,history:[]});
  const request={code:'TEST',unit:'PCS',expectedMin:'10',expectedMax:'50',min:'20',max:'60'};
  const send=(headers:Record<string,string>)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(request)});
  assert.equal((await send({origin:'https://foreign.example','x-workspace-client':'tester'})).status,403);
  assert.equal((await send({origin})).status,403);
  const disabled=await send({origin,'x-workspace-client':'tester'});assert.equal(disabled.status,503);
  assert.equal((await fetch(url+'?code='+encodeURIComponent('a'.repeat(26)))).status,400);
 }finally{await vite.close();if(previous===undefined)delete process.env.TESTER_DATA_DIR;else process.env.TESTER_DATA_DIR=previous;rmSync(dir,{recursive:true,force:true});}
});