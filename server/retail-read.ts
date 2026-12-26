import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import {validDate} from '../src/utils/dates.ts';
import {classifyStock} from '../src/utils/stockClassification.ts';

type Row=Record<string,string|null>;
export function describeMysqlFailure(stderr:string|undefined,error?:{killed?:boolean;code?:string|number|null;signal?:string|null},cli?:string):string{
 const prefix=cli?`Pembacaan MySQL retail gagal (${cli})`:'Pembacaan MySQL retail gagal';
 const lines=String(stderr??'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const detail=lines.find(line=>/^ERROR\s+\d+/i.test(line))??lines.find(line=>!/^mysql:\s*\[Warning\]/i.test(line));
 if(detail)return `${prefix}: ${detail.slice(0,300)}`;
 if(error?.killed)return `${prefix}: waktu koneksi habis (timeout).`;
 if(typeof error?.code==='string'&&error.code)return `${prefix}: proses mysql.exe gagal dijalankan (${error.code}).`;
 if(error?.signal)return `${prefix}: proses mysql.exe dihentikan (${error.signal}).`;
 if(typeof error?.code==='number'&&error.code!==0)return `${prefix} (kode keluar ${error.code}). Periksa klien, jaringan, dan akun MySQL.`;
 return `${prefix}. Periksa klien, jaringan, dan akun MySQL.`;
}
export function decodeRetailRows(output:string,fields:string[]):Row[]{
 if(!output)return [];
 const decoder=new TextDecoder('utf-8',{fatal:true});
 return output.replace(/\r?\n$/,'').split(/\r?\n/).map(line=>{
  const cols=line.split('\t');
  if(cols.length!==fields.length)throw new Error('Format data retail tidak sesuai.');
  return Object.fromEntries(cols.map((value,i)=>{
   if(value==='NULL')return [fields[i],null];
   if(value.length%2||!/^[0-9a-f]*$/i.test(value))throw new Error('Encoding retail tidak valid.');
   return [fields[i],decoder.decode(Buffer.from(value,'hex'))];
  }));
 });
}
export function validateRetailPeriod(from:string,to:string):number{
 const parse=(value:string)=>{
  if(!validDate(value))throw new Error('Tanggal tidak valid.');
  return Date.parse(value+'T00:00:00Z');
 };
 const days=(parse(to)-parse(from))/86400000+1;
 if(days<1||days>366)throw new Error('Periode harus 1â€“366 hari.');
 return days;
}
const num=(v:string|null|undefined)=>v===null||v===undefined||!v.trim()||!Number.isFinite(Number(v))?null:Number(v);
export function summarizeRetail(products:Row[],sales:Row[],days:number,coverage=days){
 const salesMap=new Map(sales.map(s=>[s.code,s]));
 const counts={empty:0,low:0,safe:0,full:0,over:0,invalid:0};
 let inventoryValue=0,estimatedOrder=0;
 const rows=products.map(p=>{
  const shop=num(p.shop),warehouse=num(p.warehouse),min=num(p.min),max=num(p.max),price=num(p.price);
  const stock=shop===null||warehouse===null?null:shop+warehouse;
  const base=p.unit?.trim()??'',options=new Map<string,number>(),ambiguous=new Set<string>();
  for(const [key,factorKey] of [['unit','factor'],['unit2','factor2'],['unit3','factor3'],['unit4','factor4']]){
   const unit=p[key]?.trim(),factor=num(p[factorKey]);
   if(!unit||factor===null||factor<=0||(key==='unit'&&factor!==1))continue;
   if(options.has(unit)&&options.get(unit)!==factor)ambiguous.add(unit);
   options.set(unit,factor);
  }
  for(const unit of ambiguous)options.delete(unit);
  if(options.get(base)!==1)options.clear();
  const units=Object.fromEntries(options),buyUnit=options.has(p.buyUnit??'')?p.buyUnit:base;
  const barcodes:Record<string,string>={};
  for(const [unitKey,barcodeKey] of [['unit','barcode'],['unit2','barcode2'],['unit3','barcode3'],['unit4','barcode4']]){
   const unit=p[unitKey]?.trim(),code=p[barcodeKey]?.trim();
   if(unit&&code&&options.has(unit)&&unit!==base)barcodes[unit]=code;
  }
  const flag=classifyStock(stock,min,max);
  const valid=flag!=='invalid';
  counts[flag]++;
  const recommended=valid?Math.max(0,max!-stock!):0;
  if(stock!==null&&stock>0&&price!==null&&price>0)inventoryValue+=stock*price;
  if(price!==null&&price>0)estimatedOrder+=recommended*price;
  const sale=salesMap.get(p.code),sold=sale?num(sale.sold):0;
  const uncertain=!!sale&&(num(sale.invalid)??1)>0;
  const avgDaily=!uncertain&&sold!==null&&sold>=0&&days>0&&stock!==null&&stock>=0?sold/days:null;
  const daysCover=avgDaily!==null&&avgDaily>0&&stock!==null?stock/avgDaily:null;
  return {code:p.code,barcode:p.barcode,name:p.name,supplierCode:p.supplierCode,supplier:p.supplier,unit:base,buyUnit,units,barcodes,shop,warehouse,stock,min,max,price,flag,recommended,sold,avgDaily,daysCover,fast:avgDaily!==null&&avgDaily>=10,slow:avgDaily!==null&&avgDaily>0&&avgDaily<=1,dead:coverage>=days&&avgDaily===0&&stock!==null&&stock>0&&days>=30,risk:daysCover!==null&&daysCover<=3};
 });
 return {counts,inventoryValue,estimatedOrder,rows,days,coverage};
}

const productFields={
 code:'b.kode',barcode:'b.kode_barcode',name:'b.nama',supplierCode:'b.supplier',supplier:'s.nama',unit:'b.satuan',factor:'b.isi',buyUnit:'b.satuanbeli',
 unit2:'b.satuan2',factor2:'b.isi2',barcode2:'b.kode_barcode2',unit3:'b.satuan3',factor3:'b.isi3',barcode3:'b.kode_barcode3',unit4:'b.satuan4',factor4:'b.isi4',barcode4:'b.kode_barcode4',shop:'b.toko',warehouse:'b.gudang',min:'b.stokmin',max:'b.stokmax',price:'b.hpp'
};
const saleFields={code:'i.kode_barang',sold:'SUM(CASE WHEN i.isi > 0 THEN i.qty * i.isi ELSE 0 END)',invalid:'SUM(CASE WHEN i.isi IS NULL OR i.isi <= 0 OR i.qty IS NULL THEN 1 ELSE 0 END)'};
const projection=(fields:Record<string,string>)=>Object.entries(fields).map(([key,expr])=>'HEX(CAST('+expr+' AS CHAR)) AS '+key).join(', ');
function config(){
 const env=process.env;
 const cli=env.TESTER_RETAIL_CLI;
 if(!cli||!env.TESTER_RETAIL_HOST||!env.TESTER_RETAIL_DATABASE||!env.TESTER_RETAIL_USER)return null;
 const port=Number(env.TESTER_RETAIL_PORT||3306);
 if(!Number.isInteger(port)||port<1||port>65535||!existsSync(cli))throw new Error('Konfigurasi klien MySQL tidak valid.');
 return {cli,host:env.TESTER_RETAIL_HOST,port,database:env.TESTER_RETAIL_DATABASE,user:env.TESTER_RETAIL_USER,password:env.TESTER_RETAIL_PASSWORD??''};
}
async function select(c:NonNullable<ReturnType<typeof config>>,query:string,fields:string[],charset:'utf8'|'latin1'='utf8'):Promise<Row[]>{
 if(!/^SELECT\s/i.test(query)||query.includes(';'))throw new Error('Adapter hanya menerima SELECT internal.');
 return new Promise<Row[]>((ok,fail)=>{
  const args=['--no-defaults','--no-login-paths','--protocol=TCP','--host='+c.host,'--port='+c.port,'--user='+c.user,'--database='+c.database,'--connect-timeout=5','--batch','--skip-column-names','--binary-mode','--skip-reconnect','--default-character-set='+charset];
  const child=execFile(c.cli,args,{env:{...process.env,MYSQL_PWD:c.password},timeout:45000,maxBuffer:32*1024*1024,windowsHide:true},(error,stdout,stderr)=>{
   if(error){
    if(charset==='utf8'&&/ERROR 1271|Illegal mix of collations/i.test(String(stderr??''))){
     select(c,query,fields,'latin1').then(ok,fail);
     return;
    }
    fail(new Error(describeMysqlFailure(stderr,error,c.cli)));return;
   }
   try{ok(decodeRetailRows(stdout,fields));}catch(err){fail(err);}
  });
  child.stdin?.on('error',()=>{});child.stdin?.end(query+';\n');
 });
}
export async function readRetailMaster(){
 const c=config();if(!c)throw new Error('MySQL retail belum dikonfigurasi.');
 const products=await select(c,'SELECT '+projection(productFields)+' FROM barang b LEFT JOIN supplier s ON s.kode=b.supplier ORDER BY b.nama,b.kode',Object.keys(productFields));
 return {rows:summarizeRetail(products,[],1).rows,at:new Date().toISOString()};
}
export function summarizeSales(rows:Row[]){
 return rows.filter(r=>!!r.code).map(r=>({code:r.code!,qty:num(r.invalid)===0?num(r.sold):null}));
}
export function retailSalesQuery(from:string,to:string){
 validateRetailPeriod(from,to);
 // Strict ISO calendar validation above limits both SQL literals to digits and hyphens.
 return 'SELECT '+projection(saleFields)+" FROM penjualan p JOIN itempenjualan i ON i.kode=p.kode WHERE "+saleCondition+" AND p.tanggal >= '"+from+"' AND p.tanggal < DATE_ADD('"+to+"', INTERVAL 1 DAY) GROUP BY i.kode_barang";
}
async function selectSales(c:NonNullable<ReturnType<typeof config>>,from:string,to:string){
 return select(c,retailSalesQuery(from,to),Object.keys(saleFields));
}
export async function readRetailSales(from:string,to:string){
 validateRetailPeriod(from,to);
 const c=config();if(!c)throw new Error('MySQL retail belum dikonfigurasi.');
 return {from,to,rows:summarizeSales(await selectSales(c,from,to))};
}
export async function readRetailReport(from:string,to:string){
 const days=validateRetailPeriod(from,to),c=config();
 if(!c)return {configured:false as const,message:'MySQL retail belum dikonfigurasi. Buat .env.retail.local dari contoh dan gunakan akun MySQL.'};
 const products=await select(c,'SELECT '+projection(productFields)+' FROM barang b LEFT JOIN supplier s ON s.kode=b.supplier ORDER BY b.nama,b.kode',Object.keys(productFields));
 const sales=await selectSales(c,from,to);
 const lastFields={last:'MAX(p.tanggal)'};
 const [lastRow]=await select(c,'SELECT '+projection(lastFields)+' FROM penjualan p WHERE '+saleCondition,Object.keys(lastFields));
 const latestSale=lastRow?.last??null;
 const covered=latestSale&&validDate(latestSale)?Math.max(0,(Math.min(Date.parse(to+'T00:00:00Z'),Date.parse(latestSale+'T00:00:00Z'))-Date.parse(from+'T00:00:00Z'))/86400000+1):0;
 const report=summarizeRetail(products,sales,days,Math.min(days,covered));
 return {configured:true as const,report:{...report,latestSale}};
}

// Stock research is read-only, using the existing MySQL adapter.
import {periods,researchCoverage,stockWindow,type StockPeriod,type StockResearchReport,type StockResearchDetail} from '../src/utils/minMaxAnalysis.ts';
import {jakartaDate} from '../src/utils/dates.ts';
const saleCondition="p.jenis IN ('PENJUALAN TOKO','PENJUALAN CABANG','PENJUALAN PARTAI') AND p.status='SUDAH DIKIRIM' AND p.tahan='False'";
const purchaseCondition="p.po='False' AND p.receive='True'";
const saleValid='i.qty>0 AND i.isi>0';
const purchaseValid='i.qty_terima>=0 AND i.isi>0';
const between=(field:string,from:string,to:string)=>field+" BETWEEN '"+from+"' AND '"+to+"'";
const numbers=(row:Row|undefined,key:string)=>num(row?.[key])??0;
const byCode=(rows:Row[])=>new Map(rows.map(r=>[r.code,r]));
const periodMap=<T>(fn:(p:StockPeriod)=>T)=>Object.fromEntries(periods.map(p=>[p,fn(p)])) as Record<StockPeriod,T>;
let mysqlTail:Promise<unknown>=Promise.resolve();
const enqueueMysql=<T>(task:()=>Promise<T>)=>{const run=mysqlTail.then(task,task);mysqlTail=run.then(()=>undefined,()=>undefined);return run;};
let researchPending:Promise<StockResearchReport>|null=null;
async function loadStockResearch():Promise<StockResearchReport>{
 const c=config();if(!c)throw Error('MySQL retail belum dikonfigurasi.');
  const dateFields={last:'MAX(p.tanggal)',first:'MIN(p.tanggal)'};
  const [salesLast]=await select(c,'SELECT '+projection(dateFields)+' FROM penjualan p WHERE '+saleCondition,Object.keys(dateFields));
  const [purchaseLast]=await select(c,'SELECT '+projection({last:dateFields.last})+' FROM pembelian p WHERE '+purchaseCondition,['last']);
  const latestSale=salesLast?.last,latestPurchase=purchaseLast?.last??null;
  if(!validDate(latestSale)||latestSale<'2000-01-01')throw Error('Tanggal penjualan terakhir tidak tersedia.');
  const earliestSale=validDate(salesLast?.first)?salesLast.first:null;
  // Latest recorded day can be partial. Exclude it and never include today.
  const asOf=[stockWindow(latestSale,2),jakartaDate(-1)].sort()[0];
  const from=stockWindow(asOf,365),from90=stockWindow(asOf,90);
  const windows=Object.fromEntries(periods.flatMap(p=>[['q'+p,"SUM(CASE WHEN p.tanggal>='"+stockWindow(asOf,p)+"' AND "+saleValid+" THEN i.qty*i.isi ELSE 0 END)"],['d'+p,"COUNT(DISTINCT CASE WHEN p.tanggal>='"+stockWindow(asOf,p)+"' AND "+saleValid+" THEN p.tanggal END)"]]));
  const salesFields={code:'i.kode_barang',...windows,fractional:'SUM(CASE WHEN '+saleValid+' AND i.qty*i.isi<>FLOOR(i.qty*i.isi) THEN 1 ELSE 0 END)',invalid:'SUM(CASE WHEN i.qty IS NULL OR i.qty<0 OR i.isi IS NULL OR i.isi<=0 THEN 1 ELSE 0 END)'};
  const sales=byCode(await select(c,'SELECT '+projection(salesFields)+' FROM penjualan p JOIN itempenjualan i ON i.kode=p.kode WHERE '+between('p.tanggal',from,asOf)+' AND '+saleCondition+' GROUP BY i.kode_barang',Object.keys(salesFields)));
  const purchaseFields={code:'i.kode_barang',qty:'SUM(CASE WHEN '+purchaseValid+' THEN i.qty_terima*i.isi ELSE 0 END)',days:'COUNT(DISTINCT CASE WHEN '+purchaseValid+' AND i.qty_terima>0 THEN p.tanggal END)',first:'MIN(CASE WHEN '+purchaseValid+' AND i.qty_terima>0 THEN p.tanggal END)',last:'MAX(CASE WHEN '+purchaseValid+' AND i.qty_terima>0 THEN p.tanggal END)',invalid:'SUM(CASE WHEN i.qty_terima IS NULL OR i.qty_terima<0 OR i.isi IS NULL OR i.isi<=0 THEN 1 ELSE 0 END)'};
  const bought=byCode(await select(c,'SELECT '+projection(purchaseFields)+' FROM pembelian p JOIN itempembelian i ON i.kode=p.kode WHERE '+between('p.tanggal',from90,asOf)+' AND '+purchaseCondition+' GROUP BY i.kode_barang',Object.keys(purchaseFields)));
  const countFields={code:'i.kode_barang',count:'COUNT(*)'};
  const counts=async(table:string,join:string,dateField:string)=>byCode(await select(c,'SELECT '+projection(countFields)+' FROM '+table+' i '+join+' WHERE '+between(dateField,from90,asOf)+' GROUP BY i.kode_barang',Object.keys(countFields)));
  const returnsSold=await counts('return_penjualan','','i.tanggal'),returnsBought=await counts('return_pembelian','','i.tanggal');
  const mutations=await counts('itemmutasi','JOIN mutasibarang p ON p.kode=i.kode','p.tanggal');
  const corrections=await counts('itemkoreksi','JOIN koreksi p ON p.kode=i.kode','p.tanggal');
  const master=await readRetailMaster();
  return {asOf,latestSale,latestPurchase,at:master.at,coverage:periodMap(p=>researchCoverage(asOf,p,earliestSale)),rows:master.rows.map(r=>{
   const s=sales.get(r.code),b=bought.get(r.code),days=numbers(b,'days'),first=b?.first??null,last=b?.last??null;
   return {...r,sales:periodMap(p=>numbers(s,'q'+p)),salesDays:periodMap(p=>numbers(s,'d'+p)),fractional:numbers(s,'fractional'),invalidSales:numbers(s,'invalid'),purchaseQty:numbers(b,'qty'),purchaseDays:days,firstPurchase:first,lastPurchase:last,purchaseInterval:days>1&&validDate(first)&&validDate(last)?(Date.parse(last)-Date.parse(first))/86400000/(days-1):null,invalidPurchase:numbers(b,'invalid'),returnsSold:numbers(returnsSold.get(r.code),'count'),returnsBought:numbers(returnsBought.get(r.code),'count'),mutations:numbers(mutations.get(r.code),'count'),corrections:numbers(corrections.get(r.code),'count')};
	  })};
}
export function readStockResearch():Promise<StockResearchReport>{
 if(!researchPending)researchPending=enqueueMysql(loadStockResearch).finally(()=>{researchPending=null;});
 return researchPending;
}
export async function readStockResearchDetail(code:string,asOf:string):Promise<StockResearchDetail>{
 if(!validDate(asOf)||asOf<'2001-01-01'||asOf>jakartaDate(-1)||typeof code!=='string'||!code.trim()||code.length>25)throw Error('Barang atau periode riset tidak valid.');
 return enqueueMysql(async()=>{
 const c=config();if(!c)throw Error('MySQL retail belum dikonfigurasi.');
 // Hex-encoded UTF-8 literal: no user-controlled SQL syntax.
 const match="i.kode_barang=CONVERT(X'"+Buffer.from(code,'utf8').toString('hex')+"' USING utf8mb4)";
 const from=stockWindow(asOf,365);
 const saleFields={month:"DATE_FORMAT(p.tanggal,'%Y-%m')",qty:'SUM(i.qty*i.isi)'};
 const sale=await select(c,'SELECT '+projection(saleFields)+' FROM itempenjualan i JOIN penjualan p ON p.kode=i.kode WHERE '+match+' AND '+between('p.tanggal',from,asOf)+' AND '+saleCondition+' AND '+saleValid+" GROUP BY month",Object.keys(saleFields));
 const purchaseFields={month:"DATE_FORMAT(p.tanggal,'%Y-%m')",qty:'SUM(i.qty_terima*i.isi)'};
 const buy=await select(c,'SELECT '+projection(purchaseFields)+' FROM itempembelian i JOIN pembelian p ON p.kode=i.kode WHERE '+match+' AND '+between('p.tanggal',from,asOf)+' AND '+purchaseCondition+' AND '+purchaseValid+" GROUP BY month",Object.keys(purchaseFields));
 const fields={date:'p.tanggal',supplier:'s.nama',unit:'i.satuan',qty:'i.qty',factor:'i.isi',received:'i.qty_terima',location:'p.lokasistok'};
 const latest=await select(c,'SELECT '+projection(fields)+' FROM itempembelian i JOIN pembelian p ON p.kode=i.kode LEFT JOIN supplier s ON s.kode=p.supplier WHERE '+match+' AND '+between('p.tanggal',from,asOf)+' AND '+purchaseCondition+' AND '+purchaseValid+' ORDER BY p.tanggal DESC,p.kode DESC LIMIT 20',Object.keys(fields));
 const months:StockResearchDetail['months']=[],a=new Date(from.slice(0,7)+'-01T00:00:00Z');
 while(a.toISOString().slice(0,7)<=asOf.slice(0,7)){const month=a.toISOString().slice(0,7);months.push({month,sales:numbers(sale.find(r=>r.month===month),'qty'),purchases:numbers(buy.find(r=>r.month===month),'qty')});a.setUTCMonth(a.getUTCMonth()+1);}
 return {months,purchases:latest.map(r=>({date:r.date??'',supplier:r.supplier??'-',unit:r.unit??'-',qty:numbers(r,'qty'),factor:numbers(r,'factor'),received:numbers(r,'received'),location:r.location??'-'}))};
 });
}
