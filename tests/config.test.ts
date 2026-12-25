import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyConfigToEnv,loadOrCreateAppConfig,loadRetailEnv} from '../server/config.ts';

test('env retail takes precedence over config defaults; config only fills missing values',()=>{
 const dir=mkdtempSync(join(tmpdir(),'retail-config-'));
 const keys=['TESTER_RETAIL_CLI','TESTER_RETAIL_HOST','TESTER_RETAIL_PORT','TESTER_RETAIL_DATABASE','TESTER_RETAIL_USER','TESTER_RETAIL_PASSWORD','TESTER_LOAD_ENV_TEST'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  writeFileSync(join(dir,'config.json'),JSON.stringify({adminPin:'123456',warehousePin:'123456',mysqlCli:'C:/config/mysql.exe',dbHost:'127.0.0.1',dbPort:3306,database:'wrong_db',user:'root',password:''}),'utf8');
  Object.assign(process.env,{TESTER_RETAIL_CLI:'C:/env/mysql.exe',TESTER_RETAIL_HOST:'10.0.0.5',TESTER_RETAIL_PORT:'3307',TESTER_RETAIL_DATABASE:'retail_db',TESTER_RETAIL_USER:'retail_user',TESTER_RETAIL_PASSWORD:'secret'});
  const {config}=loadOrCreateAppConfig(dir);
  applyConfigToEnv(config,dir);
  assert.equal(process.env.TESTER_RETAIL_CLI,'C:/env/mysql.exe');
  assert.equal(process.env.TESTER_RETAIL_HOST,'10.0.0.5');
  assert.equal(process.env.TESTER_RETAIL_PORT,'3307');
  assert.equal(process.env.TESTER_RETAIL_DATABASE,'retail_db');
  assert.equal(process.env.TESTER_RETAIL_USER,'retail_user');
  assert.equal(process.env.TESTER_RETAIL_PASSWORD,'secret');

  delete process.env.TESTER_RETAIL_HOST;
  delete process.env.TESTER_RETAIL_USER;
  delete process.env.TESTER_RETAIL_PASSWORD;
  applyConfigToEnv(config,dir);
  assert.equal(process.env.TESTER_RETAIL_HOST,'127.0.0.1');
  assert.equal(process.env.TESTER_RETAIL_USER,'root');
  assert.equal(process.env.TESTER_RETAIL_PASSWORD,undefined);

  writeFileSync(join(dir,'.env.retail.local'),'TESTER_LOAD_ENV_TEST=from-file\n','utf8');
  delete process.env.TESTER_LOAD_ENV_TEST;
  loadRetailEnv(dir);
  assert.equal(process.env.TESTER_LOAD_ENV_TEST,'from-file');
  process.env.TESTER_LOAD_ENV_TEST='keep';
  loadRetailEnv(dir);
  assert.equal(process.env.TESTER_LOAD_ENV_TEST,'keep');
 }finally{
  for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
  rmSync(dir,{recursive:true,force:true});
 }
});

test('bundled mysql client next to exe is auto-detected; explicit mysqlCli still wins',()=>{
 const dir=mkdtempSync(join(tmpdir(),'retail-config-'));
 try{
  mkdirSync(join(dir,'mysql'),{recursive:true});
  const bundled=join(dir,'mysql','mysql.exe');
  writeFileSync(bundled,'','utf8');
  writeFileSync(join(dir,'config.json'),JSON.stringify({adminPin:'123456',warehousePin:'123456',database:'retail_db',user:'root',password:''}),'utf8');
  const auto=loadOrCreateAppConfig(dir);
  assert.equal(auto.config.retailMysql.cliPath,bundled);
  assert.equal(auto.mysqlAutoDetected,true);

  writeFileSync(join(dir,'config.json'),JSON.stringify({adminPin:'123456',warehousePin:'123456',mysqlCli:'C:/custom/mysql.exe',database:'retail_db',user:'root'}),'utf8');
  const explicit=loadOrCreateAppConfig(dir);
  assert.equal(explicit.config.retailMysql.cliPath,'C:/custom/mysql.exe');
  assert.equal(explicit.mysqlAutoDetected,false);
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
});
