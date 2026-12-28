import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareVersions,createUpdateManager,parseUpdateManifest} from '../server/updater.ts';

async function serve(routes:Record<string,Buffer|string>){
 const server=createServer((req,res)=>{const path=(req.url??'').split('?')[0];const body=routes[path];if(body===undefined){res.statusCode=404;res.end('not found');return;}res.statusCode=200;res.end(body);});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();assert.ok(address&&typeof address!=='string');
 return {server,base:'http://127.0.0.1:'+address.port};
}
async function waitReady(manager:ReturnType<typeof createUpdateManager>){
 for(let i=0;i<100;i++){const status=manager.status();if(status.status==='ready'||status.status==='error')return status;await new Promise(resolve=>setTimeout(resolve,30));}
 return manager.status();
}

test('manifest validation and version comparison reject unsafe or invalid updates',()=>{
 assert.equal(compareVersions('1.2.0','1.1.9'),1);
 assert.equal(compareVersions('v1.1.0','1.1.0'),0);
 assert.equal(compareVersions('1.0.0','1.0.1'),-1);
 const sha='a'.repeat(64);
 assert.equal(parseUpdateManifest({version:'1.1.0',url:'https://example.com/a.exe',sha256:sha}).version,'1.1.0');
 assert.throws(()=>parseUpdateManifest({version:'1.1',url:'https://example.com/a.exe',sha256:sha}));
 assert.throws(()=>parseUpdateManifest({version:'1.1.0',url:'http://example.com/a.exe',sha256:sha}),/HTTPS/);
 assert.throws(()=>parseUpdateManifest({version:'1.1.0',url:'https://example.com/a.exe',sha256:'bad'}));
});

test('update manager downloads, verifies, retains state and spawns updater',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'updater-test-'));
 const payload=Buffer.from('retail-server-new-version-payload');
 const sha=createHash('sha256').update(payload).digest('hex');
 const manifest={version:'1.1.0',url:'',sha256:sha,size:payload.length,notes:'Rilis uji',publishedAt:'2026-12-22T00:00:00Z'};
 const routes:Record<string,Buffer|string>={};
 const {server,base}=await serve(routes);
 const updaterFile=join(dir,'RetailUpdater.exe'),targetFile=join(dir,'RetailServer.exe');
 manifest.url=base+'/RetailServer-1.1.0.exe';
 routes['/latest.json']=JSON.stringify(manifest);routes['/RetailServer-1.1.0.exe']=payload;
 writeFileSync(updaterFile,'updater');writeFileSync(targetFile,'old-server');
 let spawned:{file:string;args:string[]}|null=null;
 try{
  const manager=createUpdateManager({dataDir:dir,baseDir:dir,feedUrl:base+'/latest.json',enabled:true,currentVersion:'1.0.0',targetFile,updaterFile,spawnProcess:(file,args)=>{spawned={file,args};}});
  const checked=await manager.check();
  assert.equal(checked.status,'available');assert.equal(checked.latestVersion,'1.1.0');
  manager.startDownload();
  const ready=await waitReady(manager);
  assert.equal(ready.status,'ready');assert.equal(ready.progress,100);assert.equal(ready.downloadedBytes,payload.length);
  const file=join(dir,'updates','RetailServer-1.1.0.exe');
  assert.equal(existsSync(file),true);assert.deepEqual(readFileSync(file),payload);
  const applied=await manager.apply();
  assert.equal(applied.status,'applying');
  assert.ok(spawned);assert.equal(spawned!.file,updaterFile);
  for(const value of ['--pid',String(process.pid),'--target',targetFile,'--source',file,'--sha256',sha]) assert.ok(spawned!.args.includes(value),value);
  const reopened=createUpdateManager({dataDir:dir,baseDir:dir,feedUrl:base+'/latest.json',enabled:true,currentVersion:'1.0.0',targetFile,updaterFile});
  assert.equal(reopened.status().status,'ready');
  assert.equal(reopened.status().latestVersion,'1.1.0');
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});

test('update manager rejects releases that require a newer current version',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'updater-min-'));
 const payload=Buffer.from('retail-server-min-version');
 const sha=createHash('sha256').update(payload).digest('hex');
 const routes:Record<string,Buffer|string>={};
 const {server,base}=await serve(routes);
 const manifest={version:'2.0.0',url:base+'/RetailServer-2.0.0.exe',sha256:sha,size:payload.length,minVersion:'1.2.0'};
 routes['/latest.json']=JSON.stringify(manifest);routes['/RetailServer-2.0.0.exe']=payload;
 try{
  const manager=createUpdateManager({dataDir:dir,baseDir:dir,feedUrl:base+'/latest.json',enabled:true,currentVersion:'1.0.6'});
  const checked=await manager.check();
  assert.equal(checked.status,'error');
  assert.match(checked.error??'',/minimal versi 1\.2\.0/);
  const eligible=createUpdateManager({dataDir:dir,baseDir:dir,feedUrl:base+'/latest.json',enabled:true,currentVersion:'1.2.0'});
  assert.equal((await eligible.check()).status,'available');
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});

test('update manager rejects checksum mismatch and does not leave partial file',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'updater-bad-'));
 const payload=Buffer.from('corrupted-payload');
 const manifest={version:'1.2.0',url:'',sha256:'b'.repeat(64),size:payload.length,notes:''};
 const routes:Record<string,Buffer|string>={};
 const {server,base}=await serve(routes);
 manifest.url=base+'/RetailServer-1.2.0.exe';routes['/latest.json']=JSON.stringify(manifest);routes['/RetailServer-1.2.0.exe']=payload;
 try{
  const manager=createUpdateManager({dataDir:dir,baseDir:dir,feedUrl:base+'/latest.json',enabled:true,currentVersion:'1.0.0',targetFile:join(dir,'RetailServer.exe'),updaterFile:join(dir,'RetailUpdater.exe')});
  await manager.check();manager.startDownload();
  const result=await waitReady(manager);
  assert.equal(result.status,'error');assert.match(result.error??'',/Checksum/);
  assert.equal(existsSync(join(dir,'updates','RetailServer-1.2.0.exe')),false);
  assert.equal(existsSync(join(dir,'updates','RetailServer-1.2.0.exe.part')),false);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
