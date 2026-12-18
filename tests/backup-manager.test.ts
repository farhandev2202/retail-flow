import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {dueBackupName,expiredScheduledBackup,createBackupManager} from '../server/backup-manager.ts';

test('WIB schedule uses latest elapsed slot and retains manual and safety backups',()=>{
 for(const [utc,name] of [['2026-12-16T00:59:59Z',null],['2026-12-16T01:00:00Z','daily-2026-12-16-0800.sqlite'],['2026-12-16T05:00:00Z','daily-2026-12-16-1200.sqlite'],['2026-12-16T10:00:00Z','daily-2026-12-16-1700.sqlite'],['2026-12-16T17:00:00Z',null]])assert.equal(dueBackupName(new Date(utc)),name);
 const now=new Date('2026-12-16T10:00:00Z');
 assert.equal(expiredScheduledBackup('daily-2026-11-16-0800.sqlite',now),true);
 assert.equal(expiredScheduledBackup('daily-2026-11-17-0800.sqlite',now),false);
 assert.equal(expiredScheduledBackup('manual-2026-11-01T01-00-00-000Z.sqlite',now),false);
 assert.equal(expiredScheduledBackup('safety-2026-11-01T01-00-00-000Z.sqlite',now),false);
});
test('scheduler is idempotent, syncs existing snapshots without overwriting and keeps offline copies',async()=>{
 const temp=mkdtempSync(join(tmpdir(),'tester-backup-policy-')),root=join(temp,'data'),drive=join(temp,'drive'),dir=join(root,'backups');
 mkdirSync(dir,{recursive:true});mkdirSync(drive);
 const old='daily-2026-11-01-0800.sqlite',manual='manual-2026-11-01T01-00-00-000Z.sqlite';
 writeFileSync(join(dir,old),'old');writeFileSync(join(dir,manual),'manual');
 let writes=0;
 const manager=createBackupManager(root,()=>({read:()=>({state:{}}),backup:path=>{writes++;writeFileSync(path,'snapshot-'+writes,{flag:'wx'})}}),join(temp,'project'));
 try{
  await manager.configure({enabled:true,folder:drive});
  const now=new Date('2026-12-16T05:05:00Z');
  await manager.run(now);await manager.run(now);
  assert.equal(writes,1);
  const destination=join(drive,'FarhanDev Retail Backups');
  const name='daily-2026-12-16-1200.sqlite';
  assert.equal(readFileSync(join(destination,name),'utf8'),'snapshot-1');
  assert.equal(existsSync(join(dir,old)),false);assert.equal(existsSync(join(dir,manual)),true);
  assert.equal(existsSync(join(destination,old)),true);
  writeFileSync(join(destination,name),'different');
  await manager.run(now);assert.equal(readFileSync(join(destination,name),'utf8'),'different');
  assert.ok(manager.status().driveError);
  const syncing=manager.run(now);
  await manager.run(new Date('2026-12-16T10:00:00Z'));
  assert.equal(existsSync(join(dir,'daily-2026-12-16-1700.sqlite')),true);
  await syncing;
  rmSync(drive,{recursive:true,force:true});
  await manager.run(new Date('2026-12-16T10:00:00Z'));
  assert.equal(existsSync(join(dir,'daily-2026-12-16-1700.sqlite')),true);
  assert.ok(manager.status().driveError);
 }finally{rmSync(temp,{recursive:true,force:true})}
});
