import {useEffect,useMemo,useState} from 'react';
import type {PurchaseOrder} from '../types/inventory';
import {defaultStockParameters,periods,recommendStock,stockWindow,validStockParameters,researchUnitOptions,formatResearchQuantity,formatDailySales,isDeadStockRow,type StockPeriod,type StockResearchRow,type StockResearchReport,type StockResearchDetail,type SupplierStockParameters} from '../utils/minMaxAnalysis';
import {openOrderIndex} from '../utils/workflow';
import {formatDateID,formatRupiah} from '../utils/format';
import {ModalSurface} from './ModalSurface';
import {MinMaxEditor} from './MinMaxEditor';
import {stockLimitCode,type StockLimits} from '../utils/stockLimitEdit';

const fmt=(v:number|null|undefined)=>v==null?'–':v.toLocaleString('id-ID',{maximumFractionDigits:3});
const date=(v:string|null)=>v?formatDateID(v):'–';
const field='warehouse-field mt-1';
type Props={orders:PurchaseOrder[];parameters:SupplierStockParameters[];enabled:boolean;onSave:(p:SupplierStockParameters)=>void};
type ResearchItem={row:StockResearchRow;open:number;params:SupplierStockParameters|undefined;result:ReturnType<typeof recommendStock>;status:string};
const statuses:Record<string,string>={unset:'Min/Max belum diatur',raise:'Naikkan',lower:'Turunkan',mixed:'Sesuaikan',same:'Sesuai',manual:'Review manual'};
function status(row:StockResearchRow,r:ReturnType<typeof recommendStock>){
 if(r.min===null||r.max===null||row.min===null||row.max===null)return 'manual';
 if(row.min===0&&row.max===0)return 'unset';
 if(r.min===row.min&&r.max===row.max)return 'same';
 if(r.min>=row.min&&r.max>=row.max)return 'raise';
 if(r.min<=row.min&&r.max<=row.max)return 'lower';
 return 'mixed';
}
async function readJson<T>(path:string,signal?:AbortSignal):Promise<T>{
 const r=await fetch(path,{cache:'no-store',signal});const data=await r.json();if(!r.ok)throw Error(data.error??'Data riset tidak tersedia.');return data;
}
function ResearchDetail({item,report,period,enabled,onSave,onClose}:{item:ResearchItem;report:StockResearchReport;period:StockPeriod;enabled:boolean;onSave:Props['onSave'];onClose:()=>void}){
 const {row,open,params}=item;
 const options=researchUnitOptions(row);
 const [displayUnit,setDisplayUnit]=useState(row.unit);
 const selectedUnit=options.find(o=>o.unit===displayUnit)??options[0];
 const unit=selectedUnit?.unit??row.unit;
 const factor=selectedUnit?.factor??1;
 const qty=(value:number|null|undefined)=>formatResearchQuantity(value,factor);
 const pair=(min:number|null|undefined,max:number|null|undefined)=>min==null||max==null?'-':qty(min)+' / '+qty(max)+' '+unit;
 const [panel,setPanel]=useState<'summary'|'history'|'parameters'>('summary');
 const [lead,setLead]=useState(String(params?.leadDays??defaultStockParameters.leadDays)),[cycle,setCycle]=useState(String(params?.cycleDays??defaultStockParameters.cycleDays)),[safety,setSafety]=useState(String(params?.safetyDays??defaultStockParameters.safetyDays));
 const [detail,setDetail]=useState<StockResearchDetail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{if(panel!=='history'||detail)return;const controller=new AbortController();readJson<StockResearchDetail>('/api/retail/minmax-detail?'+new URLSearchParams({code:row.code??'',asOf:report.asOf}),controller.signal).then(d=>{if(!controller.signal.aborted){setDetail(d);setLoading(false);}}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Detail gagal dibaca.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();},[row.code,report.asOf,panel,detail]);
 const p={supplierCode:row.supplierCode??'',leadDays:Number(lead),cycleDays:Number(cycle),safetyDays:Number(safety)};
 const valid=!!lead.trim()&&!!cycle.trim()&&!!safety.trim()&&validStockParameters([p]);
 const r=valid?recommendStock(row,period,p,open,report.coverage[period]===period):null;
 const max=Math.max(1,...(detail?.months??[]).flatMap(m=>[m.sales,m.purchases]));
 const dirty=!params||params.leadDays!==p.leadDays||params.cycleDays!==p.cycleDays||params.safetyDays!==p.safetyDays;
 return <ModalSurface labelledBy="research-detail-title" onClose={onClose}>
  <div className="flex min-h-0 max-h-[85dvh] flex-col">
   <header className="flex items-start justify-between gap-3 border-b border-[#DCE2E7] p-4"><div className="min-w-0"><h2 id="research-detail-title" className="break-words text-lg font-semibold">{row.name}</h2><p className="text-xs text-[#52616E]">{row.barcode||row.code} / {row.supplier||'Supplier belum ada'}</p></div><button type="button" onClick={onClose} className="settings-button shrink-0">Tutup</button></header>
   <div role="group" aria-label="Tampilan detail barang" className="stock-tabs border-b border-[#DCE2E7] px-4">
    {([['summary','Ringkasan'],['history','Histori'],['parameters','Pengaturan']] as const).map(([id,label])=><button key={id} type="button" aria-pressed={panel===id} onClick={()=>{if(id==='history'&&panel!==id&&!detail){setLoading(true);setError('');}setPanel(id);}}>{label}</button>)}
   </div>
   <div className="min-h-0 overflow-y-auto p-4 space-y-4">
    {options.length>1?<div className="flex flex-wrap items-end justify-between gap-2"><label className="text-xs font-medium">Satuan tampilan<select aria-label="Satuan analisis stok" value={unit} onChange={e=>setDisplayUnit(e.target.value)} className={field}>{options.map(o=><option key={o.unit} value={o.unit}>{o.unit}{o.unit!==row.unit?` (1 ${o.unit} = ${fmt(o.factor)} ${row.unit})`: ' (dasar)'}</option>)}</select></label><p className="text-xs text-[#52616E]">{factor!==1?`Nilai asli tetap dalam ${row.unit}. ≈ berarti dibulatkan untuk tampilan.`:'Konversi sesuai master barang MySQL.'}</p></div>:<p className="text-xs text-[#52616E]">Satuan dasar: {row.unit||'-'}</p>}
    {panel==='summary'&&<section className="space-y-4" aria-label="Ringkasan riset barang">
     <div className="stock-compare">
      <div><p className="text-xs text-[#52616E]">Min / Max sekarang</p><p className="text-xl font-semibold tabular-nums">{pair(row.min,row.max)}</p>{factor!==1&&<p className="text-xs text-[#52616E]">{fmt(row.min)} / {fmt(row.max)} {row.unit}</p>}</div>
      <div><p className="text-xs text-[#52616E]">Saran Min / Max</p><p className="text-xl font-semibold tabular-nums text-[#175E47]">{pair(r?.min,r?.max)}</p>{factor!==1&&r?.min!=null&&<p className="text-xs text-[#52616E]">{fmt(r.min)} / {fmt(r.max)} {row.unit}</p>}</div>
     </div>
     <dl className="stock-facts">
      <div><dt>Stok tersedia</dt><dd>{qty(row.stock)} {unit}</dd></div>
      <div><dt>Terjual rata-rata / hari ({period} hari)</dt><dd>{formatDailySales(report.coverage[period]===period&&!row.invalidSales?row.sales[period]/period:null,factor)} {unit}</dd></div>
      <div><dt>Rata-rata beli per hari pembelian (90 hari)</dt><dd>{row.purchaseDays?qty(row.purchaseQty/row.purchaseDays)+' '+unit:'-'}</dd></div>
      <div><dt>Jarak pembelian rata-rata (90 hari)</dt><dd>{row.purchaseInterval===null?'-':fmt(row.purchaseInterval)+' hari'}</dd></div>
     </dl>
     {r?.min!=null?<p className="text-sm text-[#52616E]">Saran menggunakan {lead} hari waktu tunggu, {cycle} hari interval order, dan {safety} hari cadangan. {params&&!dirty?'Parameter supplier tersimpan.':'Masih berupa simulasi.'}</p>:<p role="status" className="text-sm text-[#7C460C]">{!valid?'Parameter tidak valid atau supplier belum tersedia.':r?.reason}</p>}
     <p className="text-xs text-[#52616E]">Saran tidak mengubah Min/Max sampai disimpan melalui tombol Edit.</p>
    </section>}
    {panel==='history'&&<section className="space-y-4" aria-label="Histori barang">    <div className="grid gap-4 lg:grid-cols-2">
     <section className="settings-surface !gap-3"><h3 className="font-semibold">Permintaan historis</h3><table className="w-full text-sm"><thead className="text-xs text-[#52616E]"><tr><th className="text-left">Periode</th><th className="text-right">Terjual</th><th className="text-right">Rata-rata / hari</th></tr></thead><tbody>{periods.map(d=><tr key={d} className="border-t border-[#DCE2E7]"><td className="py-2">{d} hari{report.coverage[d]!==d?' *':''}</td><td className="text-right">{qty(row.sales[d])}</td><td className="text-right">{formatDailySales(report.coverage[d]===d&&!row.invalidSales?row.sales[d]/d:null,factor)}</td></tr>)}</tbody></table><p className="text-xs text-[#52616E]">Qty dalam {unit}, penjualan selesai (gross). * Cakupan tanggal kurang lengkap.</p></section>
     <section className="settings-surface !gap-3"><h3 className="font-semibold">Pola restock · 90 hari</h3><dl className="settings-facts"><div><dt>Qty diterima</dt><dd>{qty(row.purchaseQty)} {unit}</dd></div><div><dt>Hari dengan pembelian</dt><dd>{fmt(row.purchaseDays)}</dd></div><div><dt>Interval rata-rata antar tanggal pembelian</dt><dd>{row.purchaseInterval===null?'Belum cukup data':fmt(row.purchaseInterval)+' hari'}</dd></div><div><dt>Pembelian terakhir di periode</dt><dd>{date(row.lastPurchase)}</dd></div></dl><p className="text-xs text-[#52616E]">Interval pembelian bukan lead time. Histori semua supplier barang ini, bukan hanya supplier utama.</p></section>
    </div>
     <details className="settings-details"><summary>Grafik dan rincian pembelian</summary><div className="mt-3 space-y-3"><h3 className="font-semibold">Tren bulanan · 365 hari</h3><p className="text-xs text-[#52616E]">Bulan pertama dan terakhir bisa parsial. Grafik dalam {unit}. Qty beli pada tabel tetap sesuai satuan faktur.</p>
     {loading?<p role="status" className="text-sm">Memuat histori barang...</p>:error?<p role="alert" className="text-sm text-[#9B2C2C]">{error}</p>:detail&&<><div className="flex flex-wrap gap-4 text-xs"><span className="flex items-center gap-2"><span className="h-3 w-3 bg-[#216B57]"/>Penjualan</span><span className="flex items-center gap-2"><span className="h-3 w-3 bg-[#9DAFBD]"/>Pembelian</span></div><div className="space-y-2">{detail.months.map(m=><div className="grid grid-cols-[64px_minmax(0,1fr)] gap-2" key={m.month}><span className="self-center text-xs tabular-nums">{m.month}</span><div className="space-y-1">{([{v:m.sales,c:'bg-[#216B57]'},{v:m.purchases,c:'bg-[#9DAFBD]'}]).map((x,i)=><div key={i} className="flex items-center gap-2"><div className="h-3 min-w-0 flex-1 rounded-sm bg-[#F1F4F5]"><div className={'h-3 rounded-sm '+x.c} style={{width:(x.v/max*100)+'%'}}/></div><span className="w-20 shrink-0 text-right text-xs tabular-nums">{qty(x.v)}</span></div>)}</div></div>)}</div>
     <h4 className="mt-3 text-sm font-semibold">20 baris pembelian terakhir</h4><div tabIndex={0} role="region" aria-label="Histori pembelian barang" className="table-scroll"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-[#F4F6F8]"><tr>{['Tanggal','Supplier','Lokasi','Qty beli','Qty diterima ('+unit+')'].map(s=><th scope="col" className="p-2" key={s}>{s}</th>)}</tr></thead><tbody>{detail.purchases.map((p,i)=><tr key={i} className="border-t"><td className="p-2">{date(p.date)}</td><td className="p-2">{p.supplier}</td><td className="p-2">{p.location}</td><td className="p-2">{fmt(p.qty)} {p.unit}</td><td className="p-2">{qty(p.received*p.factor)} {unit}</td></tr>)}{!detail.purchases.length&&<tr><td colSpan={5} className="p-3">Tidak ada pembelian tercatat.</td></tr>}</tbody></table></div></>}
     </div></details>
     <details className="settings-details"><summary>Retur, mutasi dan koreksi</summary><div className="mt-3 space-y-3"><h3 className="font-semibold">Indikator kualitas &amp; pergerakan · 90 hari</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Retur jual',row.returnsSold],['Retur beli',row.returnsBought],['Mutasi',row.mutations],['Koreksi',row.corrections]].map(([k,v])=><div key={k}><p className="text-xs text-[#52616E]">{k}</p><p className="font-semibold">{v} baris</p></div>)}</div><p className="text-xs text-[#52616E]">Indikator pergerakan tidak dikurangkan dari penjualan karena dampak stok dan alasan retur perlu diverifikasi. Histori stok kosong belum direkonstruksi.</p>     </div></details>
    </section>}
    {panel==='parameters'&&<section className="space-y-4" aria-label="Pengaturan riset barang">
     <p className="text-sm text-[#52616E]">Atur kebiasaan pembelian untuk supplier ini. Interval historis hanya contoh, bukan waktu tunggu supplier.</p>     <div className="settings-heading"><div><h3 className="font-semibold">Simulasi &amp; parameter supplier</h3><p className="text-xs text-[#52616E]">{params?'Parameter supplier tersimpan':'Asumsi awal: 3 hari lead time, 7 hari interval, 2 hari cadangan'}</p></div></div>
     <div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium">Lead time (hari)<input aria-label="Lead time analisis" type="number" min={0} max={90} step={1} value={lead} onChange={e=>setLead(e.target.value)} className={field}/></label><label className="text-xs font-medium">Interval order (hari)<input aria-label="Interval order analisis" type="number" min={1} max={90} step={1} value={cycle} onChange={e=>setCycle(e.target.value)} className={field}/></label><label className="text-xs font-medium">Cadangan (hari)<input aria-label="Hari cadangan analisis" type="number" min={0} max={30} step={1} value={safety} onChange={e=>setSafety(e.target.value)} className={field}/></label></div>
     {row.purchaseInterval!==null&&row.purchaseDays>=3&&<button type="button" className="settings-button self-start" onClick={()=>setCycle(String(Math.max(1,Math.min(90,Math.ceil(row.purchaseInterval!)))))}>Gunakan interval SKU {fmt(Math.ceil(row.purchaseInterval))} hari</button>}
     <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[#52616E]">Simpan parameter untuk seluruh barang supplier ini, bukan nilai Min/Max MySQL.</p><button type="button" disabled={!enabled||!valid||!dirty} onClick={()=>onSave(p)} className="settings-button settings-primary">Simpan parameter supplier</button></div>
     <div className="stock-compare"><div><p className="text-xs text-[#52616E]">Saran Min / Max</p><p className="font-semibold text-[#175E47]">{pair(r?.min,r?.max)}</p></div><div><p className="text-xs text-[#52616E]">Tambahan ke Max</p><p className="font-semibold">{qty(r?.order)} {unit}</p><p className="text-xs">{r?.capital==null?'-':formatRupiah(r.capital)}</p></div></div>
     {r?.min==null&&<p role="status" className="text-sm text-[#7C460C]">{r?.reason??'Parameter tidak valid.'}</p>}
     <p className="text-xs text-[#52616E]">Sisa PO aktif + draft: {qty(open)} {unit}. Stok toko {qty(row.shop)}, gudang {qty(row.warehouse)} {unit}.</p>
    </section>}
   </div>
  </div>
 </ModalSurface>;
}
export function MinMaxAnalysisView({orders,parameters,enabled,onSave}:Props){
 const [report,setReport]=useState<StockResearchReport|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [period,setPeriod]=useState<StockPeriod>(30),[query,setQuery]=useState(''),[supplier,setSupplier]=useState(''),[filter,setFilter]=useState('all'),[page,setPage]=useState(1),[selected,setSelected]=useState<string|null>(null);
 const [editCode,setEditCode]=useState<string|null>(null),[notice,setNotice]=useState('');
 const [fresh,setFresh]=useState(false),[live,setLive]=useState(false),[opening,setOpening]=useState(true);
 const load=async(signal?:AbortSignal)=>{
  setLoading(true);setFresh(false);setError('');setNotice('');
  try{
   const next=await readJson<StockResearchReport>('/api/retail/minmax',signal);
   if(!signal?.aborted){setReport(next);setFresh(true);setLive(true);}
  }catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:'Riset gagal.');}
  finally{if(!signal?.aborted)setLoading(false);}
 };
 useEffect(()=>{
  const controller=new AbortController();
  void (async()=>{
   try{const cached=await readJson<StockResearchReport|null>('/api/retail/minmax-cache',controller.signal);if(!controller.signal.aborted){setReport(cached);setLive(!!cached&&!cached.stale);if(cached?.warning)setError(cached.warning);}}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Data aktual gagal dibaca.');}finally{if(!controller.signal.aborted){setOpening(false);setLoading(false);}}
  })();
  return()=>controller.abort();
 },[]);
 const savedLimits=(limits:StockLimits)=>{
  setReport(old=>old?{...old,rows:old.rows.map(row=>row.code===limits.code?{...row,min:limits.min===null?null:Number(limits.min),max:limits.max===null?null:Number(limits.max)}:row)}:old);
  setNotice('Min/Max '+limits.code+' berhasil diperbarui di MySQL.');setEditCode(null);
 };
 const openIndex=useMemo(()=>openOrderIndex(orders),[orders]);
 const rows=useMemo(()=>{const map=new Map(parameters.map(p=>[p.supplierCode,p]));return (report?.rows??[]).map(row=>{const open=openIndex.get(JSON.stringify(['retail:'+row.code,row.unit]))??0,params=map.get(row.supplierCode??'');const result=recommendStock(row,period,params??defaultStockParameters,open,report?.coverage[period]===period);return {row,open,params,result,status:status(row,result)};});},[report,period,openIndex,parameters]);
 const suppliers=useMemo(()=>[...new Map((report?.rows??[]).filter(r=>r.supplierCode&&r.supplier).map(r=>[r.supplierCode!,r.supplier!])).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[report]);
 const coverage90=report?.coverage[90]??0;
 const filtered=useMemo(()=>rows.filter(({row,result,status})=>(!supplier||row.supplierCode===supplier)&&[row.name,row.code,row.barcode,row.supplier].some(x=>String(x??'').toLowerCase().includes(query.trim().toLowerCase()))&&(filter==='all'||filter==='priority'&&row.min===0&&row.max===0&&row.sales[90]>0||filter===status||filter==='zero'&&row.min===0&&row.max===0||filter==='empty'&&row.stock===0&&row.sales[90]>0||filter==='dead'&&isDeadStockRow(row,coverage90)||filter==='fast'&&result.avg>=10||filter==='slow'&&result.avg>0&&result.avg<=1)),[rows,supplier,query,filter,coverage90]);
 const currentPage=Math.min(page,Math.max(1,Math.ceil(filtered.length/15))),active=rows.find(r=>r.row.code===selected),editing=rows.find(r=>r.row.code===editCode);
 const unset=rows.filter(r=>r.row.min===0&&r.row.max===0&&r.row.sales[90]>0).length,empty=rows.filter(r=>r.row.stock===0&&r.row.sales[90]>0).length;
 return <section className="space-y-4 min-w-0">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Analisis Stok</h1><p className="mt-1 text-sm text-[#52616E]" role="status">{opening?'Membaca stok dan Min/Max...':loading?'Memperbarui riset MySQL...':fresh?'Riset diperbarui':live?'Stok aktual; saran dari riset terakhir':'Riset belum tersedia'}{report?' ? '+new Date(report.at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':''}</p></div><button type="button" disabled={loading||!!editCode} className="settings-button settings-primary" onClick={()=>void load()}>{loading?'Memperbarui...':'Perbarui riset'}</button></header>
  {error&&<p role="alert" className="rounded-md border border-[#E7A4A4] bg-[#FFF1F1] p-3 text-sm text-[#9B2C2C]">{error}{report?' · Hasil sebelumnya masih ditampilkan.':''}</p>}
  {notice&&<p role="status" className="rounded-md border border-[#CBD8D3] bg-[#F2F6F3] p-3 text-sm text-[#175E47]">{notice}</p>}
  {loading&&!opening&&<p role="status" className="text-sm text-[#52616E]">Memperbarui riset MySQL di background. Hasil sebelumnya belum aktual; edit Min/Max sementara dinonaktifkan.</p>}
  {!loading&&!report&&!error&&<p role="status">Belum ada hasil riset. Klik Perbarui riset untuk memulai.</p>}
  {report&&!fresh&&<p className="text-sm text-[#52616E]">Saran berasal dari riset terakhir. Perbarui riset sebelum menggunakan saran; edit manual tetap tersedia jika stok aktual berhasil dibaca.</p>}
  {report&&<>
   <section className="stock-workbench rounded-md border border-[#DCE2E7] bg-white">
    <div className="stock-toolbar stock-main-filters p-3">
     <label className="text-xs font-medium">Cari barang<input aria-label="Cari barang riset" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Nama, barcode, kode..." className={field}/></label>
     <label className="text-xs font-medium">Supplier<select aria-label="Filter supplier riset" value={supplier} onChange={e=>{setSupplier(e.target.value);setPage(1);}} className={field}><option value="">Semua supplier</option>{suppliers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label className="text-xs font-medium">Periode penjualan<select aria-label="Periode analisis stok" value={period} onChange={e=>{setPeriod(Number(e.target.value) as StockPeriod);setPage(1);}} className={field}>{periods.map(p=><option key={p} value={p}>{p} hari</option>)}</select></label>
    </div>
    <div className="stock-tabs border-b border-[#DCE2E7] px-3" role="group" aria-label="Filter utama riset">
     {([['all','Semua',rows.length],['priority','Perlu diatur',unset],['empty','Stok kosong',empty]] as const).map(([id,label,count])=><button key={id} type="button" aria-pressed={filter===id} onClick={()=>{setFilter(id);setPage(1);}}>{label} <span className="tabular-nums">({fmt(count)})</span></button>)}
    </div>
    <details className="stock-options px-3 py-2"><summary>Opsi riset{!['all','priority','empty'].includes(filter)?' (filter aktif)':''}</summary>
     <div className="stock-toolbar mt-2">

      <label className="text-xs font-medium">Kondisi<select aria-label="Filter kondisi riset" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}} className={field}><option value="all">Semua barang</option><option value="priority">Perlu diatur</option><option value="zero">Min/Max 0</option><option value="empty">Stok kosong, masih terjual</option><option value="fast">Fast moving (10+/hari)</option><option value="slow">Slow moving (0-1/hari)</option><option value="dead">Stok ada, tidak terjual 90 hari</option>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     </div>
     <p className="mt-2 text-xs text-[#52616E]">Periode {date(stockWindow(report.asOf,period))} - {date(report.asOf)}. Transaksi terakhir {date(report.latestSale)} tidak dipakai karena bisa belum lengkap. Pembelian terakhir {date(report.latestPurchase)}. Cakupan {report.coverage[period]}/{period} hari. Stok dibaca saat riset dijalankan.</p>
    </details>
    <div className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs text-[#52616E]"><span>{filtered.length.toLocaleString('id-ID')} dari {rows.length.toLocaleString('id-ID')} barang</span></div>
    <div className="table-scroll" role="region" tabIndex={0} aria-label="Tabel analisis Min Max">
     <table className="stock-research-table w-full table-fixed text-left text-sm" role="table">
      <colgroup><col className="w-[36%]"/><col className="w-[10%]"/><col className="w-[13%]"/><col className="w-[16%]"/><col className="w-[16%]"/><col className="w-[9%]"/></colgroup>
      <thead className="bg-[#F4F6F8]" role="rowgroup"><tr role="row">{['Barang','Stok','Terjual/hari','Min / Max saat ini','Saran Min / Max','Aksi'].map((h,i)=><th scope="col" role="columnheader" key={h} className={'px-3 py-3 text-xs '+(i>0&&i<5?'text-right':'')}>{h}{i===2&&<span className="block font-normal text-[#52616E]">{period} hari</span>}</th>)}</tr></thead>
      <tbody className="divide-y divide-[#DCE2E7]" role="rowgroup">
       {filtered.slice((currentPage-1)*15,currentPage*15).map(({row,params,result,status})=><tr key={row.code} role="row" className="stock-result-row">
        <th scope="row" role="rowheader" className="px-3 py-2 font-normal stock-result-name">
         <button type="button" aria-label={'Detail riset '+row.name} onClick={()=>setSelected(row.code)} className="block min-h-7 text-left font-medium text-[#175E47] hover:underline focus-visible:outline-2 focus-visible:outline-[#216B57]">{row.name}</button>
         <span className="block text-xs text-[#52616E]">{row.barcode||row.code} / {row.supplier||'-'}</span>
         <span className="block text-xs text-[#52616E]">{researchUnitOptions(row).map(o=>o.unit===row.unit?o.unit:o.unit+' ('+fmt(o.factor)+' '+row.unit+')').join(' · ')||row.unit||'-'}</span>
        </th>
        <td role="cell" className="stock-result-value px-3 py-2 text-right tabular-nums"><span className="stock-mobile-label" aria-hidden="true">Stok</span>{fmt(row.stock)}<span className="block text-xs text-[#52616E]">{row.unit||'-'}</span></td>
        <td role="cell" className="stock-result-value px-3 py-2 text-right tabular-nums"><span className="stock-mobile-label" aria-hidden="true">Terjual/hari</span>{formatDailySales(report.coverage[period]===period&&!row.invalidSales?result.avg:null)}<span className="block text-xs text-[#52616E]">{row.unit||'-'}</span>{!row.invalidSales&&<span className="block text-xs text-[#52616E]">Total{report.coverage[period]!==period?' (parsial)':''}: {row.sales[period].toLocaleString('id-ID',{maximumFractionDigits:20})}</span>}</td>
        <td role="cell" className="stock-result-value px-3 py-2 text-right tabular-nums"><span className="stock-mobile-label" aria-hidden="true">Min / Max saat ini</span>{fmt(row.min)} / {fmt(row.max)}<span className="block text-xs text-[#52616E]">{row.unit||'-'}</span></td>
        <td role="cell" className="stock-result-value px-3 py-2 text-right tabular-nums"><span className="stock-mobile-label" aria-hidden="true">Saran Min / Max</span><span className="font-semibold text-[#175E47]">{result.min===null?'-':fmt(result.min)+' / '+fmt(result.max)}</span>{result.min!==null&&<span className="block text-xs text-[#52616E]">{row.unit}</span>}<div className="mt-1"><span className={'text-xs font-medium '+(status==='raise'?'text-[#175E47]':status==='lower'||status==='manual'||status==='unset'?'text-[#7C460C]':'text-[#52616E]')}>{statuses[status]}</span>{result.min!==null&&!params&&<span className="block text-xs text-[#52616E]">Asumsi awal</span>}</div></td>
        <td role="cell" className="stock-result-status px-3 py-2"><button type="button" aria-label={'Edit Min/Max '+(row.name||row.code)} disabled={!enabled||!live||loading||!stockLimitCode(row.code)||!stockLimitCode(row.unit)} onClick={()=>{setSelected(null);setEditCode(row.code);}} className="min-h-10 rounded border border-[#CBD8D3] px-3 text-sm font-medium text-[#175E47] hover:bg-[#E3EFEA] focus-visible:outline-2 focus-visible:outline-[#216B57] disabled:opacity-50">Edit</button></td>
       </tr>)}
       {!filtered.length&&<tr role="row"><td role="cell" colSpan={6} className="p-8 text-center text-[#52616E]">Tidak ada barang yang cocok dengan filter atau pencarian ini.</td></tr>}
      </tbody>
     </table>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE2E7] p-3 text-sm"><span>{filtered.length?((currentPage-1)*15+1):0}?{Math.min(currentPage*15,filtered.length)} dari {fmt(filtered.length)} barang ? Halaman {currentPage} / {Math.max(1,Math.ceil(filtered.length/15))}</span><div className="flex gap-2"><button type="button" className="settings-button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Sebelumnya</button><button type="button" className="settings-button" disabled={currentPage*15>=filtered.length} onClick={()=>setPage(currentPage+1)}>Berikutnya</button></div></div>
   </section>
   <details className="settings-details"><summary>Ringkasan modal, metode &amp; batasan riset</summary><p className="mt-2 text-sm">Estimasi modal hasil filter: <strong>{formatRupiah(filtered.reduce((n,r)=>n+(r.result.capital??0),0))}</strong></p><p className="text-xs text-[#52616E]">Review manual: {fmt(rows.filter(r=>r.status==='manual').length)} barang. Default simulasi 3 / 7 / 2 hari (lead / interval / cadangan); interval historis ditampilkan terpisah.</p><p className="mt-2 text-xs text-[#52616E]">Min = pembulatan ke atas rata-rata penjualan harian × (lead time + cadangan); Max = rata-rata × (lead time + cadangan + interval order). Saran top-up = Max − stok fisik − sisa PO aktif/draft, minimal 0. Interval pembelian historis tidak otomatis dianggap lead time. Hanya penjualan selesai dan pembelian diterima. Barang dengan satuan pecahan, periode kurang lengkap, atau hari penjualan kurang dari 3 perlu review manual. Stok kosong historis belum tersedia; estimasi modal belum memperhitungkan pembulatan kemasan, diskon, retur atau pajak.</p></details>
   {active&&<ResearchDetail key={active.row.code} item={active} report={report} period={period} enabled={enabled&&!loading} onSave={onSave} onClose={()=>setSelected(null)}/>}
   {editing&&editCode&&<MinMaxEditor key={editCode} row={editing.row} suggestion={editing.result} enabled={enabled&&live&&!loading} onClose={()=>setEditCode(null)} onSaved={savedLimits}/>}
  </>}
 </section>;
}
