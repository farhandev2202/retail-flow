import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRetailRows, describeMysqlFailure, validateRetailPeriod, summarizeRetail, retailSalesQuery } from '../server/retail-read.ts';
test('legacy hex decoder keeps leading zero, null and UTF-8',()=>{
 const hex=(s)=>Buffer.from(s,'utf8').toString('hex');
 assert.deepEqual(decodeRetailRows(hex('001')+'\tNULL\t'+hex('Kopi é')+'\n',['code','supplier','name']),[{code:'001',supplier:null,name:'Kopi é'}]);
 assert.throws(()=>decodeRetailRows('xyz',['code']));
});
test('period is inclusive and bounded, invalid calendar dates rejected',()=>{
 assert.equal(validateRetailPeriod('2026-12-01','2026-12-14'),14);
 assert.throws(()=>validateRetailPeriod('2026-02-30','2026-03-01'));
 assert.throws(()=>validateRetailPeriod("2026-01-01' OR 1=1",'2026-12-01'));
});
test('mysql failure surfaces the real MySQL error and timeout cause',()=>{
 const warning='mysql: [Warning] Using a password on the command line interface can be insecure.\n';
 assert.equal(describeMysqlFailure(warning+"ERROR 2003 (HY000): Can't connect to MySQL server on '192.168.10.5:3306' (10061)\n"),
  "Pembacaan MySQL retail gagal: ERROR 2003 (HY000): Can't connect to MySQL server on '192.168.10.5:3306' (10061)");
 assert.match(describeMysqlFailure("ERROR 1045 (28000): Access denied for user 'root'@'192.168.10.5' (using password: YES)"),/ERROR 1045/);
 assert.equal(describeMysqlFailure('',{killed:true}),'Pembacaan MySQL retail gagal: waktu koneksi habis (timeout).');
 assert.match(describeMysqlFailure('',{code:'EACCES'}),/EACCES/);
 assert.equal(describeMysqlFailure('',{code:1}),'Pembacaan MySQL retail gagal (kode keluar 1). Periksa klien, jaringan, dan akun MySQL.');
 assert.equal(describeMysqlFailure(''),'Pembacaan MySQL retail gagal. Periksa klien, jaringan, dan akun MySQL.');
 assert.equal(describeMysqlFailure("mysql: unknown option '--no-login-paths'\n",{code:2},'C:\\app\\mysql\\mysql.exe'),
  "Pembacaan MySQL retail gagal (C:\\app\\mysql\\mysql.exe): mysql: unknown option '--no-login-paths'");
});
test('sales query counts only completed, non-held sales within the inclusive date range',()=>{
 const sql=retailSalesQuery('2026-12-01','2026-12-14');
 assert.ok(sql.includes("p.jenis IN ('PENJUALAN TOKO','PENJUALAN CABANG','PENJUALAN PARTAI')"));
 assert.ok(sql.includes("p.status='SUDAH DIKIRIM' AND p.tahan='False'"));
 assert.ok(sql.includes("p.tanggal >= '2026-12-01' AND p.tanggal < DATE_ADD('2026-12-14', INTERVAL 1 DAY)"));
 assert.ok(sql.endsWith('GROUP BY i.kode_barang'));
 assert.throws(()=>retailSalesQuery("2026-01-01' OR 1=1",'2026-12-14'));
 assert.throws(()=>retailSalesQuery('2026-12-15','2026-12-14'));
});
const summaryRows=[{code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'pcs',factor:'1',buyUnit:'box',unit2:'box',factor2:'12',unit3:null,factor3:null,unit4:null,factor4:null,shop:'4',warehouse:'1',min:'8',max:'24',price:'1000'},{code:'002',barcode:'002',name:'Teh',supplierCode:'S',supplier:'Supplier',unit:'pcs',factor:'1',shop:'4',warehouse:'0',min:'1',max:'5',price:'100',buyUnit:'pcs'},{code:'003',barcode:'003',name:'Invalid',supplierCode:'',supplier:'',unit:'pcs',factor:'1',shop:null,warehouse:'0',min:'1',max:'2',price:'10'}];
test('retail summary preserves decimals and flags fractional stock for manual review',()=>{
 const rows=[{...summaryRows[0],shop:'2.5',warehouse:'3'},summaryRows[1],summaryRows[2]];
 const report=summarizeRetail(rows,[{code:'001',sold:'140',invalid:'0'},{code:'002',sold:'0',invalid:'0'}],14);
 assert.equal(report.rows[0].stock,5.5);assert.equal(report.rows[0].flag,'invalid');assert.equal(report.rows[0].recommended,0);assert.equal(report.rows[0].avgDaily,10);assert.equal(report.rows[0].fast,true);assert.equal(report.rows[0].daysCover,.55);assert.equal(report.rows[0].units.box,12);assert.equal(report.counts.invalid,2);assert.equal(report.rows[1].recommended,1);
});
test('retail summary classifies stock without requiring supplier, price or positive min',()=>{
 const rows=[{...summaryRows[0],supplierCode:'',supplier:'',min:'0',max:'10',price:'0'},{...summaryRows[0],min:'12',max:'10'},{...summaryRows[0],shop:'-1',warehouse:'0'}];
 const report=summarizeRetail(rows,[],14);
 assert.equal(report.rows[0].flag,'safe');assert.equal(report.rows[0].recommended,5);assert.equal(report.rows[1].flag,'invalid');assert.equal(report.rows[2].flag,'invalid');
 assert.equal(report.counts.safe,1);assert.equal(report.counts.invalid,2);
});
test('dead stock requires complete sales coverage, not merely a zero sale row',()=>{
 const rows=[summaryRows[1]];
 const full=summarizeRetail(rows,[],30,30);
 assert.equal(full.rows[0].dead,true);assert.equal(full.coverage,30);
 const none=summarizeRetail(rows,[],30,0);
 assert.equal(none.rows[0].dead,false);assert.equal(none.coverage,0);
 const partial=summarizeRetail(rows,[],30,10);
 assert.equal(partial.rows[0].dead,false);assert.equal(partial.coverage,10);
});
