import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRetailRows, validateRetailPeriod, summarizeRetail, retailSalesQuery } from '../server/retail-read.ts';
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
test('sales query counts only completed, non-held sales within the inclusive date range',()=>{
 const sql=retailSalesQuery('2026-12-01','2026-12-14');
 assert.ok(sql.includes("p.jenis IN ('PENJUALAN TOKO','PENJUALAN CABANG','PENJUALAN PARTAI')"));
 assert.ok(sql.includes("p.status='SUDAH DIKIRIM' AND p.tahan='False'"));
 assert.ok(sql.includes("p.tanggal >= '2026-12-01' AND p.tanggal < DATE_ADD('2026-12-14', INTERVAL 1 DAY)"));
 assert.ok(sql.endsWith('GROUP BY i.kode_barang'));
 assert.throws(()=>retailSalesQuery("2026-01-01' OR 1=1",'2026-12-14'));
 assert.throws(()=>retailSalesQuery('2026-12-15','2026-12-14'));
});
test('retail summary preserves decimals, computes movement and invalid master',()=>{
 const rows=[{code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'pcs',factor:'1',buyUnit:'box',unit2:'box',factor2:'12',unit3:null,factor3:null,unit4:null,factor4:null,shop:'2.5',warehouse:'3',min:'8',max:'24',price:'1000'},{code:'002',barcode:'002',name:'Teh',supplierCode:'S',supplier:'Supplier',unit:'pcs',factor:'1',shop:'4',warehouse:'0',min:'1',max:'5',price:'100',buyUnit:'pcs'},{code:'003',barcode:'003',name:'Invalid',supplierCode:'',supplier:'',unit:'pcs',factor:'1',shop:null,warehouse:'0',min:'1',max:'2',price:'10'}];
 const report=summarizeRetail(rows,[{code:'001',sold:'140',invalid:'0'},{code:'002',sold:'0',invalid:'0'}],14);
 assert.equal(report.rows[0].stock,5.5);assert.equal(report.rows[0].recommended,18.5);assert.equal(report.rows[0].avgDaily,10);assert.equal(report.rows[0].fast,true);assert.equal(report.rows[0].daysCover,.55);assert.equal(report.rows[0].units.box,12);assert.equal(report.counts.invalid,1);assert.equal(report.rows[1].recommended,1);
});
