import {useId,useState} from 'react';
import type {WarehouseHistoryOrder} from '../types/inventory';
import {openPrintableDocument,receiptDocumentHtml} from '../utils/auxiliaryDocuments';
import {WarehousePriceSummary} from './WarehousePriceSummary';
import {formatDateTimeID,formatRupiah} from '../utils/format';
import {jakartaDate} from '../utils/dates';
import {ModalSurface} from './ModalSurface';
import {StatusBadge} from './StatusBadge';

type Item=WarehouseHistoryOrder['items'][number];
export type CorrectionInput={poId:string;productId:string;goodBase:number;checkedBy:string;reason:string};
const fmt=(n:number)=>n.toLocaleString('id-ID',{maximumFractionDigits:6});
export function WarehouseHistoryView({orders,busy,error,onCorrect}:{orders:WarehouseHistoryOrder[];busy:boolean;error:string;onCorrect:(input:CorrectionInput)=>Promise<boolean>}){
 const [printError,setPrintError]=useState('');
 const [query,setQuery]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const [selected,setSelected]=useState<string|null>(null),[edit,setEdit]=useState<Item|null>(null);
 const [good,setGood]=useState(''),[actor,setActor]=useState(''),[reason,setReason]=useState('');
 const title=useId(),correctionTitle=useId();
 const o=orders.find(o=>o.id===selected);
 const current=o?.items.find(i=>i.productId===edit?.productId);
 const validRange=!from||!to||from<=to;
 const inPeriod=(at:string)=>{if(!Number.isFinite(Date.parse(at)))return !from&&!to;const day=jakartaDate(0,new Date(at));return (!from||day>=from)&&(!to||day<=to);};
 const needle=query.trim().toLowerCase();
 const visible=validRange?orders.filter(o=>[o.poNumber,o.supplierName,...o.receipts.flatMap(r=>[r.deliveryNoteNo,r.checkedBy]),...(o.realizations??[]).flatMap(r=>[r.deliveryNoteNo,r.checkedBy]),...o.items.flatMap(i=>[i.name,i.sku])].some(s=>s.toLowerCase().includes(needle))&&(!from&&!to||o.receipts.some(r=>inPeriod(r.checkedAt))||o.corrections.some(c=>inPeriod(c.at))||o.realizations?.some(r=>inPeriod(r.submittedAt)))):[];
 const begin=(item:Item)=>{setEdit(item);setGood(String(item.goodBase));setReason('');};
 const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!o||!current||busy||!current.canCorrect)return;const n=Number(good);if(!good.trim()||!Number.isSafeInteger(n)||n<current.minGoodBase||n>=current.goodBase||!actor.trim()||!reason.trim())return;if(await onCorrect({poId:o.id,productId:current.productId,goodBase:n,checkedBy:actor,reason}))setEdit(null);};
 return <section className="space-y-4">
  <div><h1 className="text-2xl font-semibold tracking-tight">Riwayat Penerimaan</h1><p className="mt-1 text-sm text-[#52616E]">Lihat surat jalan, hasil pemeriksaan, dan koreksi Qty baik.</p></div>
  <div className="rounded-lg border border-[#DCE2E7] bg-white">
   <div className="grid gap-3 border-b border-[#DCE2E7] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,160px)_minmax(0,160px)_auto] sm:items-end">
    <label className="text-xs font-medium text-[#52616E]">Pencarian<input aria-label="Cari riwayat penerimaan" value={query} onChange={e=>setQuery(e.target.value)} placeholder="PO, supplier, surat jalan, barang..." className="warehouse-field mt-1"/></label>
    <label className="text-xs font-medium text-[#52616E]">Dari tanggal<input type="date" aria-label="Riwayat dari tanggal" value={from} onChange={e=>setFrom(e.target.value)} className="warehouse-field mt-1"/></label>
    <label className="text-xs font-medium text-[#52616E]">Sampai tanggal<input type="date" aria-label="Riwayat sampai tanggal" value={to} onChange={e=>setTo(e.target.value)} className="warehouse-field mt-1"/></label>
    <button type="button" onClick={()=>{setFrom('');setTo('');setQuery('');}} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm">Reset filter</button>
    {!validRange&&<p role="alert" className="text-xs text-[#9B2C2C] sm:col-span-4">Tanggal awal tidak boleh setelah tanggal akhir.</p>}
   </div>
   <div className="table-scroll" role="region" tabIndex={0} aria-label="Tabel riwayat penerimaan">
    <table className="w-full min-w-[740px] text-left text-sm"><thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr><th scope="col" className="p-3">PO / Supplier</th><th scope="col" className="p-3">Penerimaan terakhir</th><th scope="col" className="p-3">Status PO</th><th scope="col" className="p-3">Riwayat</th><th scope="col" className="p-3 text-right">Aksi</th></tr></thead>
    <tbody className="divide-y divide-[#DCE2E7]">{visible.map(o=>{const lastAt=o.receipts.at(-1)?.checkedAt??o.realizations?.at(-1)?.submittedAt??'';return <tr key={o.id}><th scope="row" className="p-3 font-medium">{o.poNumber}<span className="block font-normal text-[#52616E]">{o.supplierName}</span></th><td className="p-3">{formatDateTimeID(lastAt)}<span className="block text-xs text-[#52616E]">{o.receipts.at(-1)?.deliveryNoteNo??(o.realizations?.length?'Realisasi PO':'')}</span></td><td className="p-3"><StatusBadge status={o.status}/></td><td className="p-3">{o.receipts.length} penerimaan · {o.corrections.length} koreksi{o.realizations?.length?' · '+o.realizations.length+' realisasi':''}</td><td className="p-3 text-right"><button type="button" aria-label={'Detail penerimaan '+o.poNumber} onClick={()=>setSelected(o.id)} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm font-medium text-[#216B57]">Detail / koreksi</button></td></tr>;})}{!visible.length&&<tr><td colSpan={5} className="p-8 text-center text-[#52616E]">{orders.length?'Tidak ada riwayat yang cocok dengan filter atau pencarian.':'Belum ada riwayat penerimaan atau realisasi.'}</td></tr>}</tbody></table>
   </div><p className="border-t border-[#DCE2E7] p-3 text-xs text-[#52616E]">{visible.length} PO ditampilkan</p>
  </div>
  {o&&<ModalSurface labelledBy={title} wide busy={busy} onClose={()=>{setSelected(null);setEdit(null);}}>
   <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
    <div className="flex items-start justify-between gap-2 border-b border-[#DCE2E7] p-4"><div><h2 id={title} className="text-lg font-semibold">{o.poNumber} · Riwayat</h2><p className="text-sm text-[#52616E]">{o.supplierName}</p></div><button type="button" onClick={()=>setSelected(null)} className="min-h-11 rounded-md border px-3 text-sm">Tutup</button></div>
    <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-3 sm:p-4">
     <WarehousePriceSummary totals={o.totals} good={o.items.reduce((sum,i)=>sum+i.goodValue,0)}/>
     {o.realizations?.length?<><h3 className="font-semibold">Realisasi PO ({o.realizations.length})</h3>{o.realizations.map(r=><div key={r.id} className="rounded-md border border-[#DCE2E7] p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{r.status==='approved'?'Final':r.status==='returned'?'Perlu revisi':'Menunggu persetujuan'}</strong><span>{r.invoiceNumber} · {r.invoiceDate}</span></div><p className="text-xs text-[#52616E]">Diajukan {formatDateTimeID(r.submittedAt)} · {r.checkedBy} · Surat jalan {r.deliveryNoteNo}{r.reviewedAt?' · Ditinjau '+formatDateTimeID(r.reviewedAt)+(r.reviewedBy?' oleh '+r.reviewedBy:''):''}</p><p className="mt-1">Total aktual: <strong>{formatRupiah(r.total)}</strong> · Diskon {formatRupiah(r.discount)} · Pajak {formatRupiah(r.tax)}</p>{r.reviewReason&&<p className="mt-1 break-words">Catatan admin: {r.reviewReason}</p>}</div>)}</>:null}
     <h3 className="font-semibold">Qty penerimaan saat ini</h3><p className="text-xs text-[#52616E]">Angka kumulatif dalam satuan dasar. Koreksi tidak menghapus surat jalan asli.</p>
     <div className="table-scroll relative rounded-md border border-[#DCE2E7]" role="region" tabIndex={0} aria-label="Qty penerimaan saat ini"><table className="w-full min-w-[690px] text-left text-sm"><thead className="bg-[#F4F6F8] text-xs"><tr><th scope="col" className="p-2">Barang</th><th scope="col" className="p-2">Target</th><th scope="col" className="p-2">Baik</th><th scope="col" className="p-2">Rusak</th><th scope="col" className="p-2">Aksi</th></tr></thead><tbody className="divide-y divide-[#DCE2E7]">{o.items.map(i=><tr key={i.productId}><th scope="row" className="p-2 font-medium">{i.name}<span className="block text-xs font-normal text-[#52616E]">{i.sku}</span></th><td className="p-2 tabular-nums">{fmt(i.orderedBase)} {i.baseUnit}<span className="block text-xs text-[#52616E]">{formatRupiah(i.unitPrice)} / {i.unit}</span><span className="block text-xs text-[#52616E]">Subtotal {formatRupiah(i.lineTotal)}</span></td><td className="p-2 font-semibold text-[#175E47]">{fmt(i.goodBase)}<span className="block text-xs font-normal">{formatRupiah(i.goodValue)}</span></td><td className="p-2 text-[#9B2C2C]">{fmt(i.damagedBase)}</td><td className="p-2">{i.canCorrect?<button type="button" aria-label={'Koreksi '+i.name} onClick={()=>begin(i)} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm">Koreksi Qty</button>:<span className="text-xs text-[#52616E]">{i.lockReason}</span>}</td></tr>)}</tbody></table></div>
     <h3 className="font-semibold">Surat jalan asli ({o.receipts.length})</h3>{printError&&<p role="alert" className="text-sm text-[#9B2C2C]">{printError}</p>}
     {o.receipts.map((r,n)=><details key={n} className="rounded-md border border-[#DCE2E7] p-3"><summary className="cursor-pointer text-sm font-medium">{r.deliveryNoteNo} · {formatDateTimeID(r.checkedAt)} · {r.checkedBy}</summary><p className="mt-2 text-xs text-[#52616E]">{r.hasDiscrepancy?'Tercatat selisih':'Tercatat sesuai'}{r.summaryNote?' · '+r.summaryNote:''}</p>{r.items?<div className="mt-2 divide-y text-sm">{r.items.map(l=>{const i=o.items.find(i=>i.productId===l.productId);return <p key={l.productId} className="py-2">{i?.name??l.productId} — baik {fmt(l.goodQty)}, rusak {fmt(l.damagedQty)} {i?.unit??''}</p>})}</div>:<p className="mt-2 text-xs text-[#52616E]">Rincian per barang tidak tersedia pada histori lama.</p>}<button type="button" className="settings-button mt-2" onClick={()=>{setPrintError(openPrintableDocument(receiptDocumentHtml(o,r))?'':'Izinkan popup untuk mencetak bukti penerimaan.');}}>Cetak bukti penerimaan</button></details>)}
     <h3 className="font-semibold">Riwayat koreksi ({o.corrections.length})</h3>
     {o.corrections.length?o.corrections.map((c,n)=>{const i=o.items.find(i=>i.productId===c.productId);const base=(n:number)=>fmt(n*(i?.unitFactor??1));return <div key={n} className="rounded-md border border-[#DCE2E7] p-3 text-sm"><p className="font-medium">{i?.name??c.productId}: {base(c.previous)} → {base(c.qty)} {i?.baseUnit??i?.unit??''}</p><p className="text-xs text-[#52616E]">{formatDateTimeID(c.at)} · {c.checkedBy??'Admin / petugas tidak tercatat'}</p><p className="mt-1 break-words">{c.reason}</p></div>}):<p className="text-sm text-[#52616E]">Belum ada koreksi.</p>}
    </div>
   </div>
   {current&&<ModalSurface labelledBy={correctionTitle} busy={busy} onClose={()=>setEdit(null)}>
    <form onSubmit={submit} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)setEdit(null);}}} className="max-h-[85dvh] space-y-3 overflow-y-auto p-4">
     <h2 id={correctionTitle} className="text-lg font-semibold">Koreksi Qty baik</h2><p className="text-sm">{current.name} · {o.poNumber}</p>
     <div className="rounded-md bg-[#EDF4F1] p-3 text-sm">Qty baik tercatat: <strong>{fmt(current.goodBase)} {current.baseUnit}</strong><p className="mt-1 text-xs">Pengurangan membuka kembali sisa PO. Barang tambahan dicatat melalui penerimaan susulan.</p></div>
     <label className="block text-xs font-medium">Qty baik setelah koreksi ({current.baseUnit})<input aria-label="Qty baik setelah koreksi" type="number" min={current.minGoodBase} max={current.goodBase-1} step={1} required value={good} onChange={e=>setGood(e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="block text-xs font-medium">Nama petugas<input aria-label="Petugas koreksi" required maxLength={120} value={actor} onChange={e=>setActor(e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="block text-xs font-medium">Alasan koreksi<textarea aria-label="Alasan koreksi penerimaan" required maxLength={1000} rows={3} value={reason} onChange={e=>setReason(e.target.value)} className="warehouse-field mt-1"/></label>
     {error&&<p role="alert" className="text-sm text-[#9B2C2C]">{error}</p>}<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={()=>setEdit(null)} className="min-h-11 rounded-md border px-3 text-sm">Batal</button><button type="submit" disabled={busy||!current.canCorrect||!good.trim()||!Number.isSafeInteger(Number(good))||Number(good)<current.minGoodBase||Number(good)>=current.goodBase||!actor.trim()||!reason.trim()} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white disabled:opacity-50">Simpan koreksi</button></div>
    </form>
   </ModalSurface>}
  </ModalSurface>}
 </section>;
}
