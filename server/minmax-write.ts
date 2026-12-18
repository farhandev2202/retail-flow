import {execFile} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {decodeRetailRows} from './retail-read.ts';
import {normalizeStockLimitEdit,stockLimitCode,type StockLimits,type StockLimitEdit,type StockLimitAudit} from '../src/utils/stockLimitEdit.ts';

export type MinMaxWriter={read:(code:string)=>Promise<StockLimits|null>;update:(edit:StockLimitEdit)=>Promise<number>};
export type MinMaxConnection={cli:string;host:string;port:number;database:string;user:string;password:string};
const conflict=()=>Error('Konflik versi Min/Max: barang atau nilai sudah berubah. Muat ulang riset sebelum menyimpan.');
const uncertain=()=>Error('Hasil update belum dapat diverifikasi. Jangan ulangi penyimpanan; muat ulang riset dan periksa riwayat.');
const localHosts=['localhost','127.0.0.1','::1'];

export function createMinMaxAudit(file:string){
 const db=new DatabaseSync(file);
 try{db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS minmax_audit(
   id INTEGER PRIMARY KEY, at TEXT NOT NULL, code TEXT NOT NULL, unit TEXT NOT NULL,
   expected_min TEXT, expected_max TEXT, new_min TEXT NOT NULL, new_max TEXT NOT NULL,
   status TEXT NOT NULL CHECK(status IN ('pending','applied','conflict','uncertain'))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS minmax_audit_code ON minmax_audit(code,id DESC);`);}
 catch(error){db.close();throw error;}
 return {
  begin(edit:StockLimitEdit){
   const result=db.prepare("INSERT INTO minmax_audit(at,code,unit,expected_min,expected_max,new_min,new_max,status) VALUES(?,?,?,?,?,?,?,'pending')").run(new Date().toISOString(),edit.code,edit.unit,edit.expectedMin,edit.expectedMax,edit.min,edit.max);
   return Number(result.lastInsertRowid);
  },
  finish(id:number,status:Exclude<StockLimitAudit['status'],'pending'>){if(db.prepare("UPDATE minmax_audit SET status=? WHERE id=? AND status='pending'").run(status,id).changes!==1)throw Error('Pencatatan histori Min/Max gagal.');},
  history(code:string){if(!stockLimitCode(code))throw Error('SKU tidak valid.');return db.prepare('SELECT id,at,code,unit,expected_min AS expectedMin,expected_max AS expectedMax,new_min AS min,new_max AS max,status FROM minmax_audit WHERE code=? ORDER BY id DESC LIMIT 20').all(code) as unknown as StockLimitAudit[];},
  close(){db.close();}
 };
}
type Audit=ReturnType<typeof createMinMaxAudit>;

export async function editStockLimits(input:unknown,writer:MinMaxWriter,audit:Audit):Promise<StockLimits>{
 const edit=normalizeStockLimitEdit(input);
 const current=await writer.read(edit.code);
 if(!current||current.code!==edit.code||current.unit!==edit.unit||current.min!==edit.expectedMin||current.max!==edit.expectedMax)throw conflict();
 const id=audit.begin(edit);
 let changed:number;
 try{changed=await writer.update(edit);if(changed!==0&&changed!==1)throw uncertain();}
 catch{try{audit.finish(id,'uncertain');}catch{/* pending remains durable */}throw uncertain();}
 if(changed===0){audit.finish(id,'conflict');throw conflict();}
 try{
  const after=await writer.read(edit.code);
  if(!after||after.code!==edit.code||after.unit!==edit.unit||after.min!==edit.min||after.max!==edit.max)throw uncertain();
  audit.finish(id,'applied');
  return after;
 }catch{try{audit.finish(id,'uncertain');}catch{/* pending remains durable */}throw uncertain();}
}

// Existing SELECT-only credentials and adapter are not used for mutations.
const writerEnv=resolve(process.cwd(),'.env.minmax.local');
export function configuredMinMaxWriter():MinMaxWriter|null{
 if(process.env.TESTER_DATA_DIR)return null;
 const e=process.env;
 const local=existsSync(writerEnv)?parseEnv(readFileSync(writerEnv,'utf8')):{};
 const enabled=local.TESTER_MINMAX_ENABLED??e.TESTER_MINMAX_ENABLED;
 const user=local.TESTER_MINMAX_USER??e.TESTER_MINMAX_USER;
 const password=local.TESTER_MINMAX_PASSWORD??e.TESTER_MINMAX_PASSWORD;
 if(enabled!=='1'||!user||!password||user==='root'||user===e.TESTER_RETAIL_USER||!e.TESTER_RETAIL_CLI||!e.TESTER_RETAIL_HOST||!localHosts.includes(e.TESTER_RETAIL_HOST)||!e.TESTER_RETAIL_DATABASE)return null;
 const port=Number(e.TESTER_RETAIL_PORT||3306);
 if(!Number.isInteger(port)||port<1||port>65535||!existsSync(e.TESTER_RETAIL_CLI))return null;
 return createMysqlMinMaxWriter({cli:e.TESTER_RETAIL_CLI,host:e.TESTER_RETAIL_HOST,port,database:e.TESTER_RETAIL_DATABASE,user,password});
}
const hex=(v:string)=>"CONVERT(X'"+Buffer.from(v,'utf8').toString('hex')+"' USING utf8mb4)";
const sqlDecimal=(v:string|null)=>v===null?'NULL':v;

/** Fixed statements, with parameters bound using MySQL PREPARE / EXECUTE.
 * Transport literals are either validated decimals or UTF-8 hex; no raw user SQL. */
export function createMysqlMinMaxWriter(c:MinMaxConnection):MinMaxWriter{
 function execute(sql:string):Promise<string>{
  const args=['--no-defaults','--no-login-paths','--protocol=TCP','--host='+c.host,'--port='+c.port,'--user='+c.user,'--database='+c.database,'--connect-timeout=5','--batch','--skip-column-names','--binary-mode','--skip-reconnect','--default-character-set=utf8mb4'];
  return new Promise((ok,fail)=>{
   const child=execFile(c.cli,args,{env:{...process.env,MYSQL_PWD:c.password},timeout:15000,maxBuffer:64*1024,windowsHide:true},(error,stdout)=>{
    if(error){fail(Error('Koneksi atau izin MySQL Min/Max tidak tersedia.'));return;}
    ok(stdout);
   });
   child.stdin?.on('error',()=>{});child.stdin?.end(sql+'\n');
  });
 }
 return {
  async read(code){
   if(!stockLimitCode(code))throw Error('SKU tidak valid.');
   const sql="SET @rf_code="+hex(code)+"; PREPARE rf_read FROM 'SELECT HEX(CONVERT(kode USING utf8mb4)), HEX(CONVERT(satuan USING utf8mb4)), HEX(CAST(stokmin AS CHAR)), HEX(CAST(stokmax AS CHAR)) FROM barang WHERE kode=? AND CAST(kode AS BINARY)=CAST(? AS BINARY) LIMIT 1'; EXECUTE rf_read USING @rf_code,@rf_code; DEALLOCATE PREPARE rf_read;";
   const [row]=decodeRetailRows(await execute(sql),['code','unit','min','max']);
   if(!row)return null;
   if(row.code===null||row.unit===null)throw Error('Identitas barang MySQL tidak valid.');
   return {code:row.code,unit:row.unit,min:row.min,max:row.max};
  },
  async update(input){
   const v=normalizeStockLimitEdit(input);
   const sql="SET @rf_code="+hex(v.code)+",@rf_unit="+hex(v.unit)+",@rf_min="+sqlDecimal(v.min)+",@rf_max="+sqlDecimal(v.max)+",@rf_oldmin="+sqlDecimal(v.expectedMin)+",@rf_oldmax="+sqlDecimal(v.expectedMax)+"; PREPARE rf_write FROM 'UPDATE barang SET stokmin=?,stokmax=? WHERE kode=? AND CAST(kode AS BINARY)=CAST(? AS BINARY) AND CAST(satuan AS BINARY)=CAST(? AS BINARY) AND stokmin <=> ? AND stokmax <=> ? LIMIT 1'; EXECUTE rf_write USING @rf_min,@rf_max,@rf_code,@rf_code,@rf_unit,@rf_oldmin,@rf_oldmax; SELECT ROW_COUNT(); DEALLOCATE PREPARE rf_write;";
   const result=(await execute(sql)).trim();
   if(result!=='0'&&result!=='1')throw uncertain();
   return Number(result);
  }
 };
}
