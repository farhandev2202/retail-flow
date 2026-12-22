import { useState } from 'react';
import {jakartaDate,validDate} from '../utils/dates';
import { formatRupiah } from '../utils/format';
type Row={code:string;barcode:string;name:string;supplier:string;unit:string;buyUnit:string;units:Record<string,number>;shop:number|null;warehouse:number|null;stock:number|null;min:number|null;max:number|null;recommended:number;sold:number|null;avgDaily:number|null;daysCover:number|null;flag:string;fast:boolean;slow:boolean;dead:boolean;risk:boolean};
type Report={counts:Record<string,number>;inventoryValue:number;estimatedOrder:number;rows:Row[];days:number;coverage:number;latestSale?:string|null};
const fmt=(v:number|null)=>v===null?'—':v.toLocaleString('id-ID',{maximumFractionDigits:3});
const labels:Record<string,string>={empty:'Stok habis',low:'Stok ≤ Min',safe:'Stok aman',full:'Stok penuh',over:'Overstock',invalid:'Periksa master'};
export function RetailAnalysisView(){
 const [today]=useState(()=>jakartaDate());
 const [from,setFrom]=useState(today.slice(0,8)+'01'),[to,setTo]=useState(today);
 const [report,setReport]=useState<Report|null>(null),[message,setMessage]=useState('Data ini dibaca langsung dari MySQL retail dan tidak mengubah katalog lokal.'),[loading,setLoading]=useState(false);
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[page,setPage]=useState(1);
 const [loadedPeriod,setLoadedPeriod]=useState<{from:string;to:string}|null>(null);
 const rangeDays=validDate(from)&&validDate(to)&&from<=to?(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000+1:0;
 const rangeValid=rangeDays>=1&&rangeDays<=366;
 async function load(){
  setLoading(true);setMessage('');setReport(null);setLoadedPeriod(null);
  try{
   const response=await fetch('/api/retail?'+new URLSearchParams({from,to}),{cache:'no-store'});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??'Pembacaan gagal.');
   if(!data.configured){setMessage(data.message);return;}
   setReport(data.report);setLoadedPeriod({from,to});setPage(1);setMessage('Data retail berhasil dibaca. Rekomendasi ini belum memperhitungkan PO tester atau retur penjualan.');
  }catch(err){setMessage(err instanceof Error?err.message:'Pembacaan gagal.');}finally{setLoading(false);}
 }
 const filtered=report?.rows.filter(r=>(filter==='all'||r.flag===filter||(filter==='fast'&&r.fast)||(filter==='slow'&&r.slow)||(filter==='dead'&&r.dead)||(filter==='risk'&&r.risk))&&[r.name,r.code,r.barcode,r.supplier].some(v=>String(v??'').toLowerCase().includes(query.toLowerCase())))??[];
 return <section className="space-y-4">
  <div><h1 className="text-2xl font-semibold">Analisis retail</h1><p className="mt-1 text-sm text-[#52616E]">Master barang, stok toko/gudang, dan penjualan · read-only.</p></div>
  <form onSubmit={e=>{e.preventDefault();void load();}} className="flex flex-wrap items-end gap-3 rounded-lg border border-[#DCE2E7] bg-white p-4">
   <label className="text-xs text-[#52616E]">Dari tanggal<input required type="date" value={from} onChange={e=>setFrom(e.target.value)} className="mt-1 block min-h-11 rounded-md border px-3"/></label>
   <label className="text-xs text-[#52616E]">Sampai tanggal<input required type="date" min={from} value={to} onChange={e=>setTo(e.target.value)} className="mt-1 block min-h-11 rounded-md border px-3"/></label>
   <button disabled={loading||!rangeValid} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm text-white disabled:opacity-50">{loading?'Membaca…':'Baca data retail'}</button>
   {!rangeValid&&<p role="alert" className="w-full text-xs text-[#9B2C2C]">Rentang tanggal tidak valid. Pastikan tanggal awal tidak setelah tanggal akhir dan maksimal 366 hari.</p>}
  </form>
  <p role="status" className="text-sm text-[#52616E]">{message}</p>
  {report&&loadedPeriod&&<p className="text-xs text-[#52616E]">Periode dimuat: {loadedPeriod.from} s.d. {loadedPeriod.to} · {report.days} hari.</p>}
  {report&&report.coverage<report.days&&<p role="status" className="rounded-md border border-[#DFA4A4] bg-[#FFF1F1] p-3 text-sm text-[#9B2C2C]">Cakupan penjualan {report.coverage} dari {report.days} hari{report.latestSale?' · transaksi terakhir '+report.latestSale:''}. Kekosongan di luar cakupan tidak berarti dead stock.</p>}
  {report&&<>
   <div className="grid gap-3 rounded-lg border border-[#DCE2E7] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
    <div><p className="text-xs text-[#52616E]">Nilai persediaan</p><p className="text-lg font-semibold">{formatRupiah(report.inventoryValue)}</p></div>
    <div><p className="text-xs text-[#52616E]">Estimasi order</p><p className="text-lg font-semibold">{formatRupiah(report.estimatedOrder)}</p></div>
    <div><p className="text-xs text-[#52616E]">Risiko kehabisan</p><p className="text-lg font-semibold">{report.rows.filter(r=>r.risk).length}</p></div>
    <div><p className="text-xs text-[#52616E]">Barang perlu order</p><p className="text-lg font-semibold">{report.rows.filter(r=>r.recommended>0).length}</p></div>
   </div>
   <div className="overflow-hidden rounded-lg border border-[#DCE2E7] bg-white">
    <div className="flex flex-wrap gap-2 border-b border-[#DCE2E7] p-3"><input aria-label="Cari master retail" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Cari barang, barcode, supplier..." className="min-h-11 min-w-0 flex-1 rounded-md border px-3 text-sm"/>
    <select aria-label="Filter analisis" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}} className="min-h-11 rounded-md border px-3 text-sm"><option value="all">Semua kondisi</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}<option value="fast">Fast moving</option><option value="slow">Slow moving</option><option value="dead">Dead stock</option><option value="risk">Risiko habis</option></select></div>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabel analisis retail"><table className="w-full min-w-[960px] text-left text-xs"><thead className="bg-[#F4F6F8]"><tr>{['Barang / Barcode','Supplier','Toko','Gudang','Min / Max','Saran','Terjual','Rata-rata/hari','Ketahanan (hari)','Satuan beli','Status'].map(s=><th key={s} scope="col" className="p-3">{s}</th>)}</tr></thead><tbody className="divide-y divide-[#DCE2E7]">{filtered.slice((page-1)*50,page*50).map((r,i)=><tr key={r.code+'-'+i}><th scope="row" className="p-3 font-medium">{r.name}<span className="block font-mono text-[#52616E]">{r.barcode}</span></th><td className="p-3">{r.supplier||'—'}</td><td className="p-3">{fmt(r.shop)}</td><td className="p-3">{fmt(r.warehouse)}</td><td className="p-3">{fmt(r.min)} / {fmt(r.max)}</td><td className="p-3 font-semibold">{fmt(r.recommended)} {r.unit}</td><td className="p-3">{fmt(r.sold)}</td><td className="p-3">{fmt(r.avgDaily)}</td><td className="p-3">{fmt(r.daysCover)}</td><td className="p-3">{r.buyUnit}{r.units[r.buyUnit]>1?' × '+r.units[r.buyUnit]:''}</td><td className="p-3">{labels[r.flag]??r.flag}{r.risk?' · Risiko':''}</td></tr>)}{!filtered.length&&<tr><td colSpan={11} className="p-6 text-center text-sm text-[#52616E]">Tidak ada barang yang cocok dengan filter atau periode ini.</td></tr>}</tbody></table></div>
    <div className="flex items-center justify-between p-3 text-sm"><span>{filtered.length} barang</span><div className="flex gap-3"><button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="min-h-11 disabled:opacity-50">Sebelumnya</button><span className="self-center">{page}</span><button type="button" disabled={page*50>=filtered.length} onClick={()=>setPage(p=>p+1)} className="min-h-11 disabled:opacity-50">Berikutnya</button></div></div>
   </div>
  </>}
 </section>;
}
