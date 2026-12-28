import {useEffect,useMemo,useRef,useState} from 'react';
import type {OrderRealization,Product,PurchaseOrder,RealizationLine} from '../types/inventory';
import {itemBaseUnit,orderBaseQuantity} from '../utils/units';
import {formatDateTimeID} from '../utils/format';
import {evaluateSuppliers,realizationComparison} from '../utils/supplierEvaluation';
import {realizationLineAmount} from '../utils/realizationReceipt';
import {receivingUnits,receivingBarcode,scanUnit} from '../utils/receivingUnits';
import {jakartaDate} from '../utils/dates';

const money=(n:number)=>'Rp '+n.toLocaleString('id-ID');
const statusLabel:Record<OrderRealization['status'],string>={pending:'Menunggu keputusan Admin',waiting_warehouse:'Menunggu konfirmasi Gudang',returned:'Perlu revisi Gudang',approved:'Final'};
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
type Snapshot={revision:number;orders:PurchaseOrder[]};
type Entry={productId:string;name:string;sku:string;unit:string;expected:number;goodBase:number;damagedBase:number};
const field='warehouse-field';
const button='min-h-11 rounded-md border border-slate-300 px-3 text-sm font-medium disabled:opacity-50';
const primary=button+' bg-[#216B57] text-white';

function printRealization(order:PurchaseOrder,r:OrderRealization){
 const w=window.open('','_blank','width=950,height=700');
 if(!w){window.alert('Izinkan pop-up untuk mencetak faktur.');return;}
 w.opener=null;
 const doc=w.document;doc.title='Realisasi '+order.poNumber;
 const style=doc.createElement('style');style.textContent='body{font:13px Arial,sans-serif;color:#111;margin:28px}table{border-collapse:collapse;width:100%;margin:15px 0}td,th{border:1px solid #999;padding:6px;text-align:left}tr{break-inside:avoid}h1{font-size:22px}@page{size:A4 landscape;margin:12mm}';doc.head.append(style);
 const add=(tag:string,text:string)=>{const e=doc.createElement(tag);e.textContent=text;doc.body.append(e);};
 add('h1',r.status==='approved'?'Faktur Realisasi Final':'Realisasi - '+statusLabel[r.status]);
 add('p',order.poNumber+' | '+order.supplierName+(r.invoiceNumber?' | Faktur '+r.invoiceNumber+' | '+r.invoiceDate:''));
 add('p','Gudang: '+r.checkedBy+' | Surat jalan: '+r.deliveryNoteNo+' | Admin: '+(r.reviewedBy??'-'));
 const table=doc.createElement('table');
 const row=(cells:string[],head=false)=>{const tr=table.insertRow();for(const value of cells){const c=doc.createElement(head?'th':'td');c.textContent=value;tr.append(c);}};
 row(['Barang','Satuan','PO awal','Baik','Rusak','Kurang','Tambah','Nilai awal','Nilai aktual','Alasan'],true);
 for(const l of realizationComparison(r))row([l.name,l.unit,String(l.ordered),String(l.good),String(l.damaged),String(l.shortage),String(l.additional),money(l.originalValue),money(l.finalValue),l.reason]);
 doc.body.append(table);
 add('p','PO awal: '+money(r.original.total)+' | Subtotal: '+money(r.subtotal)+' | Diskon: '+money(r.discount)+' | Pajak: '+money(r.tax));
 add('h2','Total aktual: '+money(r.total)+' | Selisih: '+money(r.total-r.original.total));
 add('p','Diajukan: '+formatDateTimeID(r.submittedAt)+' | Ditinjau: '+(r.reviewedAt?formatDateTimeID(r.reviewedAt):'-')+' | Catatan: '+(r.warehouseNote||r.reviewReason||'-'));
 w.focus();w.print();
}
const statusTone:Record<OrderRealization['status'],string>={pending:'border-amber-300 bg-amber-50 text-amber-900',waiting_warehouse:'border-sky-300 bg-sky-50 text-sky-900',returned:'border-red-300 bg-red-50 text-red-800',approved:'border-[#BFE3D4] bg-[#E3EFEA] text-[#175E47]'};
export function RealizationDetails({order,r}:{order:PurchaseOrder;r:OrderRealization}){
 const note=r.warehouseNote||r.reviewReason,rows=realizationComparison(r);
 return <section className="space-y-3 rounded-lg border border-[#DCE2E7] bg-white p-4">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-2"><strong className="break-words text-base">{order.poNumber}</strong><span className={'rounded-full border px-2 py-0.5 text-xs font-medium '+statusTone[r.status]}>{statusLabel[r.status]}</span></div>
    <p className="mt-0.5 text-sm text-[#52616E]">{order.supplierName}</p>
    <p className="mt-1 text-xs text-[#52616E]">Gudang: {r.checkedBy} · Admin: {r.reviewedBy??'-'}{r.invoiceNumber?' · Faktur '+r.invoiceNumber+' ('+r.invoiceDate+')':''}</p>
    <p className="text-xs text-[#52616E]">{formatDateTimeID(r.submittedAt)}{r.reviewedAt?' · ditinjau '+formatDateTimeID(r.reviewedAt):''}{r.confirmedAt?' · dikonfirmasi '+formatDateTimeID(r.confirmedAt):''}</p>
    {note&&<p className="mt-1 break-words text-xs text-[#52616E]">Catatan: {note}</p>}
   </div>
   <button className={button} onClick={()=>printRealization(order,r)}>Cetak / Simpan PDF</button>
  </div>
  <div className="grid gap-2 sm:grid-cols-3">
   <div className="rounded-md bg-[#F7F9FA] p-2.5"><p className="text-xs text-[#52616E]">Nilai PO awal</p><p className="font-semibold tabular-nums">{money(r.original.total)}</p></div>
   <div className="rounded-md bg-[#F7F9FA] p-2.5"><p className="text-xs text-[#52616E]">Nilai aktual</p><p className="font-semibold tabular-nums">{money(r.total)}</p></div>
   <div className="rounded-md bg-[#F7F9FA] p-2.5"><p className="text-xs text-[#52616E]">Selisih</p><p className={'font-semibold tabular-nums '+(r.total-r.original.total===0?'':r.total-r.original.total<0?'text-[#9B2C2C]':'text-[#175E47]')}>{money(r.total-r.original.total)}</p></div>
  </div>
  <details className="rounded-md border border-[#DCE2E7]">
   <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-[#52616E]">Rincian barang ({rows.length})</summary>
   <div className="table-scroll overflow-x-auto border-t border-[#DCE2E7]"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr>{['Barang','PO awal','Baik','Rusak','Kurang','Tambah','Nilai awal','Aktual','Alasan'].map(t=><th className="p-2" key={t}>{t}</th>)}</tr></thead><tbody>{rows.map(l=><tr key={l.productId} className="border-t border-[#E9EEF1]">{[(l.name),l.ordered+' '+l.unit,l.good,l.damaged,l.shortage,l.additional,money(l.originalValue),money(l.finalValue),l.reason||'-'].map((v,i)=><td className="p-2 align-top" key={i}>{v}</td>)}</tr>)}</tbody></table></div>
  </details>
 </section>;
}
function entriesFor(order:PurchaseOrder,last?:OrderRealization):Entry[]{
 const byId=new Map((last?.lines??[]).map(l=>[l.productId,l]));
 return order.items.map(i=>({productId:i.productId,name:i.name,sku:i.sku,unit:itemBaseUnit(i),expected:orderBaseQuantity(i),goodBase:byId.get(i.productId)?.goodBase??0,damagedBase:byId.get(i.productId)?.damagedBase??0}));
}
export function WarehouseIncoming({request,onActivityChange,onChanged,defaultCheckedBy}:{request:Request;onActivityChange:(active:boolean,busy:boolean)=>void;onChanged?:()=>void;defaultCheckedBy?:string}){
 const [data,setData]=useState<Snapshot>(),[order,setOrder]=useState<PurchaseOrder>(),[mode,setMode]=useState<'check'|'confirm'>('check');
 const [entries,setEntries]=useState<Entry[]>([]),[meta,setMeta]=useState({checkedBy:'',deliveryNoteNo:'',summaryNote:''});
 const [scan,setScan]=useState(''),[scanMessage,setScanMessage]=useState<{ok:boolean;text:string}|null>(null);
 const [selectedUnits,setSelectedUnits]=useState<Record<string,string>>({}),[highlightedId,setHighlightedId]=useState<string|null>(null),[full,setFull]=useState(false);
 const scanField=useRef<HTMLInputElement>(null);
 const [confirmReason,setConfirmReason]=useState(''),[showReject,setShowReject]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(true),lock=useRef(false);
 useEffect(()=>{onActivityChange(!!order,busy);},[order,busy,onActivityChange]);
 useEffect(()=>()=>onActivityChange(false,false),[onActivityChange]);
 useEffect(()=>{let alive=true;request('realization').then(result=>{if(alive)setData(result as Snapshot);}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Daftar kedatangan gagal dibaca.');}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[request]);
 useEffect(()=>{
  if(!order&&!busy)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[order,busy]);
 useEffect(()=>{
  const sync=()=>setFull(!!document.fullscreenElement);
  document.addEventListener('fullscreenchange',sync);
  return()=>{document.removeEventListener('fullscreenchange',sync);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});};
 },[]);
 useEffect(()=>{if(order&&mode==='check')scanField.current?.focus();},[order,mode]);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Permintaan gagal.');}finally{lock.current=false;setBusy(false);}};
 const load=()=>run(async()=>{setData(await request('realization') as Snapshot);setOrder(undefined);onChanged?.();});
 const select=(o:PurchaseOrder)=>{setNotice('');setError('');setScan('');setScanMessage(null);const last=o.realizations?.at(-1);setOrder(o);setMode(last?.status==='waiting_warehouse'?'confirm':'check');const next=entriesFor(o,last?.status==='returned'?last:undefined);setEntries(next);setHighlightedId(next[0]?.productId??null);setSelectedUnits({});setMeta({checkedBy:last?.checkedBy||defaultCheckedBy||'',deliveryNoteNo:last?.deliveryNoteNo??'',summaryNote:''});setConfirmReason('');setShowReject(false);};
 const update=(id:string,patch:Partial<Entry>)=>{setEntries(old=>old.map(l=>l.productId===id?{...l,...patch}:l));setHighlightedId(id);};
 const scanAdd=()=>{
  if(!order||!scan.trim())return;
  try{
   const effective=Object.fromEntries(order.items.map(i=>[i.productId,selectedUnits[i.productId]??i.unit]));
   const match=scanUnit(order.items,scan,effective);
   const current=entries.find(e=>e.productId===match.productId);
   if(!current)throw Error('Barang tidak ditemukan pada PO ini.');
   const next=match.factor+current.goodBase;
   update(match.productId,{goodBase:next});
   setScanMessage({ok:true,text:current.name+' +1 '+match.unit+(match.factor>1?' ('+match.factor+' '+current.unit+')':'')+' · '+next+' / '+current.expected+' '+current.unit});
   setScan('');setError('');
  }catch(e){setScanMessage({ok:false,text:e instanceof Error?e.message:'Barcode tidak dikenali pada PO ini.'});}
  scanField.current?.focus();
 };
 const submit=()=>run(async()=>{
  if(!order||!data)return;
  if(!meta.checkedBy.trim()||!meta.deliveryNoteNo.trim())throw Error('Nama petugas dan nomor surat jalan wajib diisi.');
  if(!window.confirm('Simpan hasil cek kedatangan?'))return;
  await request('realization',{method:'POST',body:JSON.stringify({revision:data.revision,poId:order.id,checkedBy:meta.checkedBy,deliveryNoteNo:meta.deliveryNoteNo,summaryNote:meta.summaryNote,lines:entries.map(({productId,goodBase,damagedBase})=>({productId,goodBase,damagedBase}))})});
  setOrder(undefined);setNotice('Hasil cek tersimpan. Menunggu keputusan Admin.');setData(await request('realization') as Snapshot);onChanged?.();
 });
 const confirm=async(decision:'approved'|'rejected')=>run(async()=>{
  if(!order||!data)return;
  if(decision==='rejected'&&!confirmReason.trim())throw Error('Tulis alasan perbedaan terlebih dahulu.');
  await request('realization-confirm',{method:'POST',body:JSON.stringify({revision:data.revision,poId:order.id,decision,reason:confirmReason,confirmedBy:order.realizations?.at(-1)?.checkedBy})});
  setOrder(undefined);setNotice(decision==='approved'?'Realisasi final tersimpan.':'Dikembalikan ke Admin untuk diputuskan ulang.');setData(await request('realization') as Snapshot);onChanged?.();
 });
 const last=order?.realizations?.at(-1);
 const visibleOrders=(data?.orders??[]).filter(o=>o.realizations?.at(-1)?.status!=='approved');
 return <section className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="text-lg font-semibold">Kedatangan Barang</h1><p className="text-sm text-slate-600">Cek barang yang datang, lalu kirim ke Admin. Penambahan barang atau qty dilakukan Admin.</p></div><button className={button} disabled={busy} onClick={()=>{if(!order||window.confirm('Buang pemeriksaan yang belum tersimpan?'))void load();}}>{busy?'Memuat...':'Muat ulang'}</button></div>
  {error&&<p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice&&<p role="status" className="rounded-md bg-[#E3EFEA] p-3 text-sm text-[#175E47]">{notice}</p>}
  {!order&&visibleOrders.map(o=>{const r=o.realizations?.at(-1);return <div key={o.id} className="space-y-2">{!r?<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-white p-3"><div><p className="font-semibold">{o.poNumber} - {o.supplierName}</p><p className="text-sm text-slate-600">{o.items.length} jenis barang · menunggu dicek</p></div><button className={primary} disabled={busy} onClick={()=>select(o)}>Cek Kedatangan</button></div>:<><RealizationDetails order={o} r={r}/>{r.status==='returned'&&<button className={primary} disabled={busy} onClick={()=>select(o)}>Perbaiki Hasil Cek</button>}{r.status==='waiting_warehouse'&&<button className={primary} disabled={busy} onClick={()=>select(o)}>Konfirmasi Final Admin</button>}</>}</div>;})}
  {!order&&data&&visibleOrders.length===0&&<p className="text-sm text-slate-600">Tidak ada PO yang perlu dicek.</p>}
  {order&&mode==='check'&&(()=>{
   const focusEntry=entries.find(l=>l.productId===highlightedId)??entries[0];
   const focusItem=order.items.find(i=>i.productId===focusEntry?.productId);
   const focusGood=focusEntry?.goodBase??0,focusDamage=focusEntry?.damagedBase??0,focusRemaining=(focusEntry?.expected??0)-focusGood-focusDamage;
   const focusTone=scanMessage&&!scanMessage.ok?'error':focusDamage>0?'damage':focusRemaining<0?'over':focusEntry&&focusRemaining===0&&focusGood>0?'complete':'ready';
   const focusState=scanMessage&&!scanMessage.ok?'SCAN DITOLAK':focusDamage>0?'ADA BARANG RUSAK':focusRemaining<0?'JUMLAH LEBIH':focusEntry&&focusRemaining===0&&focusGood>0?'JUMLAH SESUAI':scanMessage?.ok?'SCAN BERHASIL':'SIAP SCAN';
   return <form inert={busy} className={'rounded-md border bg-white p-3 '+(full?'warehouse-station-full':'')} onSubmit={e=>{e.preventDefault();void submit();}}>
    <div className={full?'warehouse-full-layout':'space-y-3'}>
     <div className="warehouse-main space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{order.poNumber} - {order.supplierName}</h2><button type="button" className={button} onClick={()=>{if(window.confirm('Buang pemeriksaan yang belum tersimpan?'))setOrder(undefined);}} disabled={busy}>Kembali</button></div>
    {last?.status==='returned'&&last.reviewReason&&<p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Catatan Admin: {last.reviewReason}</p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><label className="text-sm">Petugas gudang<input aria-label="Petugas gudang" className={field} required value={meta.checkedBy} onChange={e=>setMeta(m=>({...m,checkedBy:e.target.value}))}/></label><label className="text-sm">Surat jalan<input aria-label="Surat jalan" className={field} required value={meta.deliveryNoteNo} onChange={e=>setMeta(m=>({...m,deliveryNoteNo:e.target.value}))}/></label><label className="text-sm sm:col-span-2">Catatan (opsional)<input aria-label="Catatan pemeriksaan" className={field} value={meta.summaryNote} onChange={e=>setMeta(m=>({...m,summaryNote:e.target.value}))}/></label></div>
    <div className="border-b border-[#DCE2E7] pb-3">
     <label htmlFor="warehouse-scan" className="font-semibold text-sm">Scan barcode / SKU</label>
     <div className="mt-2 flex flex-wrap items-center gap-2"><input id="warehouse-scan" ref={scanField} autoComplete="off" aria-label="Scan barcode atau SKU" className={field+' min-w-0 flex-1 basis-56'} value={scan} onChange={e=>{setScan(e.target.value);setScanMessage(null);}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();scanAdd();}}}/><button type="button" className={button} disabled={busy||!scan.trim()} onClick={scanAdd}>Tambah Scan</button><button type="button" className={button} onClick={()=>setEntries(old=>old.map(l=>({...l,goodBase:l.expected-l.damagedBase>0?l.expected-l.damagedBase:0})))}>Semua Sesuai</button></div>
    </div>
    <div className="warehouse-focus" data-tone={focusTone} aria-label="Fokus pemindaian">
     <div className="flex flex-wrap items-center justify-between gap-2"><p className="warehouse-focus-state">{focusState}</p><button type="button" onClick={()=>{if(full){setFull(false);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});}else{setFull(true);void document.documentElement.requestFullscreen?.().catch(()=>{});}scanField.current?.focus();}} className="min-h-11 rounded-md border border-current px-3 text-sm font-medium">{full?'Keluar layar penuh':'Layar penuh'}</button></div>
     <h2 className="warehouse-focus-name">{focusEntry?.name??'Pindai barcode barang'}</h2>
     <p className="warehouse-focus-code">{focusItem?(receivingBarcode(focusItem)??focusItem.sku)+' · '+focusEntry?.unit:'Scanner + Enter, atau isi Qty manual di tabel.'}</p>
     {focusEntry&&<div className="warehouse-focus-metrics">
      <div><span>Target ({focusEntry.unit})</span><strong>{focusEntry.expected}</strong></div>
      <div className="warehouse-metric-good"><span>Baik ({focusEntry.unit})</span><strong>{focusGood}</strong></div>
      <div className="warehouse-metric-damage"><span>Rusak ({focusEntry.unit})</span><strong>{focusDamage}</strong></div>
      <div className="warehouse-metric-left"><span>{focusRemaining<0?'Lebih':'Kurang'} ({focusEntry.unit})</span><strong>{Math.abs(focusRemaining)}</strong></div>
     </div>}
     {scanMessage&&<p role={scanMessage.ok?'status':'alert'} className={'mt-3 text-base font-semibold '+(scanMessage.ok?'':'warehouse-focus-state')}>{scanMessage.text}</p>}
    </div>
      </div>
      <div className="warehouse-side space-y-3">
    <div id="warehouse-inspection-table" className="flex flex-wrap items-center justify-between gap-2 px-1 py-1"><h2 className="text-sm font-semibold">Daftar pemeriksaan ({entries.length} jenis)</h2><p className="text-xs text-[#52616E]">Qty baik dan rusak mengikuti satuan cek yang dipilih.</p></div>
    <div className="warehouse-table-scroll table-scroll relative border-t border-[#DCE2E7]" role="region" aria-label="Tabel pemeriksaan barang" tabIndex={0}><table className="warehouse-table w-full border-collapse text-left text-sm"><thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr>{['Barang / Barcode','Pesan','Satuan cek','Baik','Rusak','Status',''].map(t=><th scope="col" className="p-2" key={t}>{t}</th>)}</tr></thead><tbody className="divide-y divide-[#DCE2E7]">{entries.map(l=>{
     const item=order.items.find(i=>i.productId===l.productId),options=item?receivingUnits(item):[{unit:l.unit,factor:1}];
     const preferred=options.find(u=>u.unit===(selectedUnits[l.productId]??item?.unit));
     const chosen=preferred&&l.goodBase%preferred.factor===0&&l.damagedBase%preferred.factor===0?preferred:options.find(u=>u.factor===1)??options[0];
     const factor=chosen.factor,actual=l.goodBase+l.damagedBase,diff=actual-l.expected,complete=diff===0&&l.damagedBase===0,over=diff>0;
     const setUnitQty=(key:'goodBase'|'damagedBase',raw:string)=>{const value=Math.max(0,Math.trunc(Number(raw)||0))*factor;update(l.productId,{[key]:value});};
     return <tr key={l.productId} id={'qc-item-'+l.productId} className={[complete?'warehouse-row-complete':over?'warehouse-row-over':'',highlightedId===l.productId?'warehouse-highlight':''].filter(Boolean).join(' ')}><th scope="row" className="p-2 font-medium">{l.name}<span className="block text-xs font-normal text-[#52616E]">{l.sku} · {item?(receivingBarcode(item)??'Barcode belum tersedia'):'-'}</span>{options.some(u=>u.factor>1&&u.barcode)&&<details className="mt-1 text-xs font-normal text-[#52616E]"><summary className="cursor-pointer">Barcode kemasan</summary>{options.filter(u=>u.factor>1&&u.barcode).map(u=><p key={u.unit}>{u.unit}: {u.barcode}</p>)}</details>}</th><td className="p-2 tabular-nums">{item&&item.unit!==l.unit?<><strong>{item.orderedQty} {item.unit}</strong><span className="block text-xs text-[#52616E]">{l.expected} {l.unit}</span></>:<>{l.expected} {l.unit}</>}</td><td className="p-2"><select aria-label={'Satuan pengecekan '+l.name} value={chosen.unit} onChange={e=>setSelectedUnits(prev=>({...prev,[l.productId]:e.target.value}))} className={field}>{options.map(u=><option key={u.unit} value={u.unit} disabled={l.goodBase%u.factor!==0||l.damagedBase%u.factor!==0}>{u.unit}{u.factor>1?' × '+u.factor:''}</option>)}</select></td><td className="p-2"><input aria-label={'Qty baik '+l.name} className={field+' min-w-24 text-right tabular-nums'} type="number" min="0" step="1" required value={l.goodBase/factor} onChange={e=>setUnitQty('goodBase',e.target.value)}/></td><td className="p-2"><input aria-label={'Qty rusak '+l.name} className={field+' min-w-24 text-right tabular-nums text-[#9B2C2C]'} type="number" min="0" step="1" value={l.damagedBase/factor} onChange={e=>setUnitQty('damagedBase',e.target.value)}/></td><td className="p-2 text-xs">{complete?'Sesuai':diff<0?'Kurang '+Math.abs(diff)+' '+l.unit:diff>0?'Lebih '+diff+' '+l.unit:'Rusak '+l.damagedBase+' '+l.unit}</td><td className="p-2"><div className="flex flex-nowrap gap-2"><button type="button" className={button+' shrink-0 whitespace-nowrap border-[#216B57]/40 bg-[#E3EFEA] text-[#175E47]'} onClick={()=>update(l.productId,{goodBase:Math.max(0,l.expected-l.damagedBase)})}>Lengkap</button><button type="button" className={button+' shrink-0 whitespace-nowrap'} onClick={()=>update(l.productId,{goodBase:0,damagedBase:0})}>Tidak Datang</button></div></td></tr>;
    })}</tbody></table></div>
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#DCE2E7] pt-2"><button type="submit" className={primary} disabled={busy||!meta.checkedBy.trim()||!meta.deliveryNoteNo.trim()}>Simpan Hasil Cek</button></div>
      </div>
     </div>
   </form>;
  })()}
  {order&&mode==='confirm'&&last&&<section className="space-y-3 rounded-md border bg-white p-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{order.poNumber} - {order.supplierName}</h2><p className="text-sm text-slate-600">Final dari Admin. Konfirmasi bila barang sudah sesuai.</p></div><button className={button} disabled={busy} onClick={()=>setOrder(undefined)}>Kembali</button></div>
   {last.reviewReason&&<p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Catatan Admin: {last.reviewReason}</p>}
   <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Barang','PO awal','Final baik','Final rusak','Kurang','Tambah','Alasan'].map(t=><th className="border-b p-2" key={t}>{t}</th>)}</tr></thead><tbody>{realizationComparison(last).map(l=><tr key={l.productId}><td className="p-2">{l.name}</td><td className="p-2">{l.ordered} {l.unit}</td><td className="p-2 font-semibold">{l.good} {l.unit}</td><td className="p-2">{l.damaged} {l.unit}</td><td className="p-2">{l.shortage}</td><td className="p-2">{l.additional}</td><td className="p-2">{l.reason||'-'}</td></tr>)}</tbody></table></div>
   {!showReject?<div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>void confirm('approved')}>Sesuai, Selesaikan</button><button className={button} disabled={busy} onClick={()=>setShowReject(true)}>Ada Beda</button></div>:<div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3"><label className="block text-sm">Alasan perbedaan<input className={field} value={confirmReason} onChange={e=>setConfirmReason(e.target.value)}/></label><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||!confirmReason.trim()} onClick={()=>void confirm('rejected')}>Kembalikan ke Admin</button><button className={button} disabled={busy} onClick={()=>setShowReject(false)}>Batal</button></div></div>}
  </section>}
 </section>;
}
type ReviewLine=Pick<RealizationLine,'productId'|'goodBase'|'damagedBase'|'basePrice'|'priceFactor'|'reason'>;
type ReviewExtra={lines?:ReviewLine[];invoiceNumber?:string;invoiceDate?:string;discount?:number;tax?:number};
function AdminReviewCard({order,r,products,reviewedBy,reason,busy,enabled,onReview}:{order:PurchaseOrder;r:OrderRealization;products:Product[];reviewedBy:string;reason:string;busy:boolean;enabled:boolean;onReview:(order:PurchaseOrder,decision:'approved'|'adjusted'|'returned',extra?:ReviewExtra)=>Promise<void>}){
 const [lines,setLines]=useState<RealizationLine[]>(()=>r.lines.map(l=>({...l})));
 const [invoiceNumber,setInvoiceNumber]=useState(r.invoiceNumber);
 const [invoiceDate,setInvoiceDate]=useState(r.invoiceDate||jakartaDate());
 const [discount,setDiscount]=useState(r.discount),[tax,setTax]=useState(r.tax);
 const [search,setSearch]=useState(''),[error,setError]=useState('');
 const update=(id:string,patch:Partial<RealizationLine>)=>setLines(old=>old.map(l=>l.productId===id?{...l,...patch}:l));
 const sig=(rows:RealizationLine[])=>JSON.stringify(rows.map(l=>[l.productId,l.goodBase,l.damagedBase]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 const changedQty=sig(lines)!==sig(r.lines);
 let subtotal=0;
 try{subtotal=lines.reduce((n,l)=>n+realizationLineAmount(l.goodBase,l.basePrice,l.priceFactor),0);}catch{subtotal=NaN;}
 const total=subtotal-discount+tax;
 const totalValid=Number.isSafeInteger(total)&&total>=0&&discount>=0&&tax>=0&&discount<=subtotal;
 const matches=useMemo(()=>{const q=search.trim().toLowerCase();if(!q)return [];return products.filter(p=>p.retail?.active!==false&&!lines.some(l=>l.productId===p.id)&&[p.name,p.sku,p.barcode,...(p.purchaseUnits??[]).map(u=>u.barcode??'')].some(v=>v.toLowerCase().includes(q))).slice(0,8);},[search,products,lines]);
 const addProduct=(p:Product)=>{
  setError('');setLines(old=>[...old,{productId:p.id,name:p.name,sku:p.sku,baseUnit:p.unit,expectedBase:0,goodBase:0,damagedBase:0,basePrice:p.buyPrice,reason:'Tambahan Admin',amount:0}]);setSearch('');
 };
 const submit=(decision:'approved'|'adjusted'|'returned')=>{
  if(decision==='returned'){void onReview(order,'returned');return;}
  if(!totalValid){setError('Periksa qty, harga, diskon, atau pajak.');return;}
  const hasInvoice=!!invoiceNumber.trim();
  if((total>0||hasInvoice)&&(!hasInvoice||!invoiceDate)){setError('Isi nomor dan tanggal faktur.');return;}
  const invoice=total>0||hasInvoice?{invoiceNumber:invoiceNumber.trim(),invoiceDate}:{invoiceNumber:'',invoiceDate:''};
  const finalLines=lines.map(l=>({productId:l.productId,goodBase:l.goodBase,damagedBase:l.damagedBase,basePrice:l.basePrice,...(l.priceFactor!==undefined?{priceFactor:l.priceFactor}:{}),reason:l.reason.trim()||'Keputusan Admin'}));
  void onReview(order,decision,{lines:finalLines,...invoice,discount,tax});
 };
 return <section className="space-y-4 rounded-lg border border-[#DCE2E7] bg-white p-4 shadow-sm">
  <div>
   <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">{order.poNumber}</h3><span className={'rounded-full border px-2 py-0.5 text-xs font-medium '+statusTone[r.status]}>{statusLabel[r.status]}</span></div>
   <p className="mt-0.5 text-sm text-[#52616E]">{order.supplierName}</p>
   <p className="mt-1 text-xs text-[#52616E]">Dicek {r.checkedBy} · Surat jalan {r.deliveryNoteNo} · {formatDateTimeID(r.submittedAt)}</p>
   {r.warehouseNote&&<p className="mt-1 break-words text-sm text-[#52616E]">Catatan Gudang: {r.warehouseNote}</p>}
  </div>
  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><label className="text-xs font-medium">Nomor faktur<input aria-label="Nomor faktur admin" className={field} value={invoiceNumber} onChange={e=>setInvoiceNumber(e.target.value)}/></label><label className="text-xs font-medium">Tanggal faktur<input aria-label="Tanggal faktur admin" className={field} type="date" value={invoiceDate} onChange={e=>setInvoiceDate(e.target.value)}/></label><div className="sm:col-span-2 flex items-end justify-end"><strong className="tabular-nums">Total final: {money(Number.isFinite(total)?total:0)}</strong></div></div>
  <div className="relative"><label className="text-xs font-medium">Tambah varian / barang dari katalog<input aria-label="Cari varian tambahan" className={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ketik nama, SKU, atau barcode..."/></label>{matches.length>0&&<div className="mt-1 flex flex-wrap gap-1">{matches.map(p=><button type="button" key={p.id} className={button} onClick={()=>addProduct(p)}>+ {p.name} ({p.unit})</button>)}</div>}</div>
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Barang','Final baik','Final rusak','Alasan',''].map(t=><th className="border-b p-2" key={t}>{t}</th>)}</tr></thead><tbody>{lines.map(l=>{const extra=!order.items.some(i=>i.productId===l.productId);return <tr key={l.productId}><td className="p-2">{l.name}<span className="block text-xs text-slate-500">{l.sku} · {l.baseUnit}</span></td><td className="p-2"><input aria-label={'Qty baik admin '+l.name} className={field+' min-w-24'} type="number" min="0" step="1" value={l.goodBase} onChange={e=>update(l.productId,{goodBase:Math.max(0,Math.trunc(Number(e.target.value)||0))})}/></td><td className="p-2"><input aria-label={'Qty rusak admin '+l.name} className={field+' min-w-24'} type="number" min="0" step="1" value={l.damagedBase} onChange={e=>update(l.productId,{damagedBase:Math.max(0,Math.trunc(Number(e.target.value)||0))})}/></td><td className="p-2"><input aria-label={'Alasan admin '+l.name} className={field+' min-w-32'} value={l.reason} onChange={e=>update(l.productId,{reason:e.target.value})}/></td><td className="p-2">{extra&&<button type="button" className={button} onClick={()=>setLines(old=>old.filter(x=>x.productId!==l.productId))}>Hapus</button>}</td></tr>;})}</tbody></table></div>
  <details className="rounded-md border p-2 text-sm"><summary className="cursor-pointer font-medium">Harga, diskon, pajak</summary><div className="mt-2 grid gap-2 sm:grid-cols-2">{lines.map(l=><label key={l.productId} className="text-xs font-medium">Harga {l.name} / {l.priceFactor??1} {l.baseUnit}<input aria-label={'Harga admin '+l.name} className={field} type="number" min="0" step="1" value={l.basePrice} onChange={e=>update(l.productId,{basePrice:Math.max(0,Math.trunc(Number(e.target.value)||0))})}/></label>)}<label className="text-xs font-medium">Diskon<input aria-label="Diskon admin" className={field} type="number" min="0" step="1" value={discount} onChange={e=>setDiscount(Math.max(0,Math.trunc(Number(e.target.value)||0)))}/></label><label className="text-xs font-medium">Pajak<input aria-label="Pajak admin" className={field} type="number" min="0" step="1" value={tax} onChange={e=>setTax(Math.max(0,Math.trunc(Number(e.target.value)||0)))}/></label></div></details>
  {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
  <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||!enabled||!reviewedBy.trim()||!totalValid} onClick={()=>submit(changedQty?'adjusted':'approved')}>{changedQty?'Kirim ke Gudang untuk Konfirmasi':'Selesaikan Sesuai Kedatangan'}</button><button className={button} disabled={busy||!enabled||!reviewedBy.trim()||!reason.trim()} onClick={()=>submit('returned')}>Kembalikan ke Gudang</button></div>
 </section>;
}
export function AdminRealization({orders,products,enabled,onRefresh,defaultAdminName}:{orders:PurchaseOrder[];products:Product[];enabled:boolean;onRefresh:()=>Promise<void>;defaultAdminName?:string}){
 const [query,setQuery]=useState(''),[statusFilter,setStatusFilter]=useState<'pending'|'waiting_warehouse'|'returned'|'approved'|'all'>('pending'),[from,setFrom]=useState(''),[to,setTo]=useState('');const [reviewedBy,setReviewedBy]=useState(defaultAdminName??''),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false);
 const allRows=useMemo(()=>orders.flatMap(o=>(o.realizations??[]).map(r=>({o,r}))),[orders]);
 const counts=useMemo(()=>{const c={pending:0,waiting_warehouse:0,returned:0,approved:0};for(const {r} of allRows)c[r.status]++;return c;},[allRows]);
 const tabs=[['pending','Perlu Diputuskan'],['waiting_warehouse','Menunggu Gudang'],['returned','Dikembalikan'],['approved','Selesai'],['all','Semua']] as const;
 const visible=useMemo(()=>{const q=query.trim().toLowerCase();return allRows.filter(({o,r})=>(!q||(o.poNumber+' '+o.supplierName).toLowerCase().includes(q))&&(!from||!!r.invoiceDate&&r.invoiceDate>=from)&&(!to||!!r.invoiceDate&&r.invoiceDate<=to)&&(statusFilter==='all'||r.status===statusFilter));},[allRows,query,from,to,statusFilter]);
 const review=async(o:PurchaseOrder,decision:'approved'|'adjusted'|'returned',extra:ReviewExtra={})=>{
  if(lock.current||!enabled)return;
  if(!reviewedBy.trim()){setError('Nama admin wajib diisi.');return;}
  if(decision==='returned'&&!reason.trim()){setError('Catatan keputusan wajib diisi untuk pengembalian.');return;}
  if(!window.confirm('Simpan keputusan admin?'))return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const res=await fetch('/api/workspace',{cache:'no-store'});if(!res.ok)throw Error('Database tidak tersedia.');const data=await res.json();
   const current=(data.state?.orders as PurchaseOrder[]|undefined)?.find(x=>x.id===o.id)?.realizations?.at(-1);if(current?.id!==o.realizations?.at(-1)?.id||current?.status!=='pending')throw Error('Pengajuan berubah. Muat ulang halaman.');
   const saved=await fetch('/api/workspace/realization-review',{method:'POST',headers:{'Content-Type':'application/json','x-workspace-client':'tester'},body:JSON.stringify({revision:data.revision,poId:o.id,decision,reviewedBy,reason,...extra})});if(!saved.ok){const result=await saved.json();throw Error(result.error??'Review gagal.');}await onRefresh();setNotice(decision==='adjusted'?'Final Admin dikirim ke Gudang untuk konfirmasi.':decision==='returned'?'Dikembalikan ke Gudang.':'Realisasi diselesaikan.');setStatusFilter(decision==='adjusted'?'waiting_warehouse':decision==='returned'?'returned':'approved');
  }catch(e){setError(e instanceof Error?e.message:'Review gagal.');}finally{lock.current=false;setBusy(false);}
 };
 const evaluation=evaluateSuppliers(orders).sort((a,b)=>(b.shortage+b.additional)-(a.shortage+a.additional));
 return <section className="space-y-4">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold tracking-tight">Kedatangan & Realisasi PO</h1><p className="mt-1 text-sm text-[#52616E]">Tinjau hasil cek gudang, tambah varian atau qty bila perlu, lalu selesaikan.</p></div><button className={button} disabled={busy||!enabled} onClick={()=>void onRefresh()}>Muat ulang</button></div>
  <div className="space-y-3 rounded-lg border border-[#DCE2E7] bg-white p-3">
   <div className="grid gap-3 md:grid-cols-[minmax(180px,0.8fr)_minmax(220px,1fr)_minmax(220px,1.2fr)]">
    <label className="text-xs font-medium text-[#52616E]">Nama admin<input aria-label="Nama admin" className={field+' mt-1'} value={reviewedBy} onChange={e=>setReviewedBy(e.target.value)}/></label>
    <label className="text-xs font-medium text-[#52616E]">Catatan keputusan <span className="font-normal">(wajib jika dikembalikan)</span><input aria-label="Catatan keputusan" className={field+' mt-1'} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <label className="text-xs font-medium text-[#52616E]">Cari PO / supplier<input aria-label="Cari PO atau supplier" className={field+' mt-1'} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nomor PO atau nama supplier..."/></label>
   </div>
   <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter status realisasi">
    {tabs.map(([id,label])=><button key={id} type="button" aria-pressed={statusFilter===id} onClick={()=>setStatusFilter(id)} className={'min-h-10 rounded-md px-3 text-xs font-medium '+(statusFilter===id?'bg-[#216B57] text-white':'bg-[#E9EEF1] text-[#52616E] hover:bg-[#DCE2E7]')}>{label} ({id==='all'?allRows.length:counts[id]})</button>)}
   </div>
   <details className="text-xs text-[#52616E]"><summary className="cursor-pointer">Filter tanggal faktur</summary><div className="mt-2 flex flex-wrap gap-3"><label className="text-xs font-medium">Dari<input type="date" className={field+' mt-1'} value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-xs font-medium">Sampai<input type="date" className={field+' mt-1'} value={to} onChange={e=>setTo(e.target.value)}/></label></div></details>
  </div>
  {error&&<p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice&&<p role="status" className="rounded-md bg-[#E3EFEA] p-3 text-sm text-[#175E47]">{notice}</p>}
  {visible.length===0?<p className="rounded-lg border border-dashed border-[#BCC8D1] bg-white p-8 text-center text-sm text-[#52616E]">{statusFilter==='pending'?'Tidak ada pengajuan yang perlu diputuskan.':statusFilter==='waiting_warehouse'?'Tidak ada yang menunggu konfirmasi Gudang.':statusFilter==='returned'?'Tidak ada yang dikembalikan ke Gudang.':statusFilter==='approved'?'Belum ada realisasi final.':'Belum ada data realisasi yang cocok.'}</p>:<div className="space-y-3">{visible.map(({o,r})=><div key={r.id}>{r.status==='pending'?<AdminReviewCard order={o} r={r} products={products} reviewedBy={reviewedBy} reason={reason} busy={busy} enabled={enabled} onReview={review}/>:<RealizationDetails order={o} r={r}/>}</div>)}</div>}
  <details className="rounded-lg border border-[#DCE2E7] bg-white p-3"><summary className="cursor-pointer text-sm font-semibold">Evaluasi supplier (PO final)</summary>{evaluation.length?<div className="table-scroll mt-3 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr>{['Supplier','PO final','PO kurang','PO tambah','Harga berubah','Rusak','Nominal awal','Nominal final'].map(t=><th key={t} className="p-2">{t}</th>)}</tr></thead><tbody>{evaluation.map(s=><tr key={s.supplierId} className="border-t border-[#E9EEF1]">{[s.supplierName,s.count,s.shortage,s.additional,s.priceChanged,s.damaged,money(s.originalTotal),money(s.finalTotal)].map((v,i)=><td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>:<p className="mt-2 text-xs text-[#52616E]">Belum ada PO final untuk dievaluasi.</p>}</details>
 </section>;
}
