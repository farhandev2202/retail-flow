import {useEffect,useRef,useState} from 'react';
import type {OrderRealization,Product,PurchaseOrder} from '../types/inventory';
import {itemBaseUnit,itemFactor,orderBaseQuantity} from '../utils/units';
import {jakartaDate} from '../utils/dates';
import {formatDateTimeID} from '../utils/format';
import {evaluateSuppliers,realizationComparison} from '../utils/supplierEvaluation';
import {realizationLineAmount,realizationScanMatch,type RealizationLineInput} from '../utils/realizationReceipt';

const money=(n:number)=>'Rp '+n.toLocaleString('id-ID');
const statusLabel={pending:'Menunggu persetujuan',returned:'Perlu revisi',approved:'Final'};
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
type Entry=RealizationLineInput & {name:string;unit:string;expected:number};
type Snapshot={revision:number;orders:PurchaseOrder[]};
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
 add('p',order.poNumber+' | '+order.supplierName+' | Faktur '+r.invoiceNumber+' | '+r.invoiceDate);
 add('p','Gudang: '+r.checkedBy+' | Surat jalan: '+r.deliveryNoteNo+' | Admin: '+(r.reviewedBy??'-'));
 const table=doc.createElement('table');
 const row=(cells:string[],head=false)=>{const tr=table.insertRow();for(const value of cells){const c=doc.createElement(head?'th':'td');c.textContent=value;tr.append(c);}};
 row(['Barang','Satuan','PO awal','Baik','Rusak','Kurang','Tambah','Nilai awal','Nilai aktual','Alasan'],true);
 for(const l of realizationComparison(r))row([l.name,l.unit,String(l.ordered),String(l.good),String(l.damaged),String(l.shortage),String(l.additional),money(l.originalValue),money(l.finalValue),l.reason]);
 doc.body.append(table);
 add('p','PO awal: '+money(r.original.total)+' | Subtotal: '+money(r.subtotal)+' | Diskon: '+money(r.discount)+' | Pajak: '+money(r.tax));
 add('h2','Total aktual: '+money(r.total)+' | Selisih: '+money(r.total-r.original.total));
 add('p','Diajukan: '+formatDateTimeID(r.submittedAt)+' | Ditinjau: '+(r.reviewedAt?formatDateTimeID(r.reviewedAt):'-')+' | Catatan: '+(r.reviewReason??'-'));
 w.focus();w.print();
}
export function RealizationDetails({order,r}:{order:PurchaseOrder;r:OrderRealization}){
 return <section className="space-y-3 rounded-md border bg-white p-3">
 <div className="flex flex-wrap items-center justify-between gap-2"><div><strong>{order.poNumber} - {order.supplierName}</strong><p className="text-sm">{statusLabel[r.status]} | Faktur {r.invoiceNumber} | {r.invoiceDate}</p><p className="text-sm">Gudang: {r.checkedBy} | Admin: {r.reviewedBy??'-'} | {r.reviewReason}</p><p className="text-xs">{formatDateTimeID(r.submittedAt)}{r.reviewedAt?' / '+formatDateTimeID(r.reviewedAt):''}</p></div><button className={button} onClick={()=>printRealization(order,r)}>Cetak / Simpan PDF</button></div>
 <div className="flex flex-wrap gap-5 text-sm"><span>PO awal: <b>{money(r.original.total)}</b></span><span>Aktual: <b>{money(r.total)}</b></span><span>Selisih: <b>{money(r.total-r.original.total)}</b></span></div>
 <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Barang','PO awal','Baik','Rusak','Kurang','Tambah','Nilai awal','Aktual','Alasan'].map(t=><th className="border-b p-2" key={t}>{t}</th>)}</tr></thead><tbody>{realizationComparison(r).map(l=><tr key={l.productId}>{[l.name,l.ordered+' '+l.unit,l.good,l.damaged,l.shortage,l.additional,money(l.originalValue),money(l.finalValue),l.reason||'-'].map((v,i)=><td className="border-b p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>
 </section>;
}
function initialEntries(o:PurchaseOrder):Entry[]{
 const last=o.realizations?.at(-1);
 if(last?.status==='returned')return last.lines.map(l=>({...{productId:l.productId,goodBase:l.goodBase,damagedBase:l.damagedBase,basePrice:l.basePrice,...(l.priceFactor!==undefined?{priceFactor:l.priceFactor}:{}),reason:l.reason},name:l.name,unit:l.baseUnit,expected:l.expectedBase}));
 return o.items.map(i=>({productId:i.productId,name:i.name,unit:itemBaseUnit(i),expected:orderBaseQuantity(i),goodBase:0,damagedBase:0,basePrice:i.unitPrice%itemFactor(i)===0?i.unitPrice/itemFactor(i):i.unitPrice,...(i.unitPrice%itemFactor(i)!==0?{priceFactor:itemFactor(i)}:{}),reason:''}));
}
export function WarehouseRealization({request,onActivityChange}:{request:Request;onActivityChange:(active:boolean,busy:boolean)=>void}){
 const [data,setData]=useState<Snapshot>();const [order,setOrder]=useState<PurchaseOrder>();
 const [entries,setEntries]=useState<Entry[]>([]);const [query,setQuery]=useState('');const [matches,setMatches]=useState<Product[]>([]);
 const [meta,setMeta]=useState({checkedBy:'',deliveryNoteNo:'',invoiceNumber:'',invoiceDate:jakartaDate(),discount:0,tax:0});
 const [error,setError]=useState('');const [notice,setNotice]=useState('');const [busy,setBusy]=useState(false);const lock=useRef(false);
 useEffect(()=>{onActivityChange(!!order,busy);},[order,busy,onActivityChange]);
 useEffect(()=>()=>onActivityChange(false,false),[onActivityChange]);
 useEffect(()=>{
  if(!order&&!busy)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[order,busy]);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Permintaan gagal.');}finally{lock.current=false;setBusy(false);}};
 const load=()=>run(async()=>{setData(await request('realization') as Snapshot);setOrder(undefined);setMatches([]);});
 const select=(o:PurchaseOrder)=>{setNotice('');setOrder(o);setEntries(initialEntries(o));const r=o.realizations?.at(-1);setMeta({checkedBy:r?.checkedBy??'',deliveryNoteNo:r?.deliveryNoteNo??'',invoiceNumber:r?.invoiceNumber??'',invoiceDate:r?.invoiceDate??jakartaDate(),discount:r?.discount??o.discount??0,tax:r?.tax??o.taxAmount??(o.includeTax?Math.round(o.items.reduce((n,i)=>n+i.unitPrice*i.orderedQty,0)*.11):0)});setMatches([]);setQuery('');};
 const update=(id:string,patch:Partial<Entry>)=>setEntries(old=>old.map(l=>l.productId===id?{...l,...patch}:l));
 const search=()=>run(async()=>{
 const code=query.trim().toLowerCase();
 const snapshot=(order?.items??[]).flatMap(i=>{
  const units=i.receivingUnits?.filter(u=>u.barcode?.toLowerCase()===code)??[];
  return units.length?units.map(u=>({id:i.productId,factor:u.factor})):i.barcode.toLowerCase()===code||i.sku.toLowerCase()===code?[{id:i.productId,factor:itemFactor(i)}]:[];
 });
 if(snapshot.length>1)throw Error('Barcode ambigu. Pilih barang dan isi Qty secara manual.');
 if(snapshot.length===1){const match=snapshot[0];setEntries(old=>old.map(l=>l.productId===match.id?{...l,goodBase:l.goodBase+match.factor}:l));setQuery('');setMatches([]);return;}
 const result=await request('realization-catalog?q='+encodeURIComponent(code)) as {products:Product[]};
 const match=realizationScanMatch(result.products,code);
 if(match){add(match.product,match.factor);return;}
 setMatches(result.products);if(!result.products.length)setError('Barang tidak ditemukan.');
 });
 const add=(p:Product,factor=1)=>{
  const existing=entries.find(e=>e.productId===p.id),goodBase=(existing?.goodBase??0)+factor;
  if(!Number.isSafeInteger(goodBase)){setError('Qty terlalu besar.');return;}
  setEntries(old=>existing?old.map(e=>e.productId===p.id?{...e,goodBase}:e):[...old,{productId:p.id,name:p.name,unit:p.unit,expected:0,goodBase,damagedBase:0,basePrice:p.buyPrice??0,reason:''}]);
  setMatches([]);setQuery('');
 };
 let subtotal:number;
 try{subtotal=entries.reduce((n,l)=>n+realizationLineAmount(l.goodBase,l.basePrice,l.priceFactor),0);}catch{subtotal=NaN;}
 const submit=()=>run(async()=>{if(!order||!data)return;if(!window.confirm('Kirim pemeriksaan aktual ke admin?'))return;await request('realization',{method:'POST',body:JSON.stringify({revision:data.revision,poId:order.id,...meta,lines:entries.map(({productId,goodBase,damagedBase,basePrice,priceFactor,reason})=>({productId,goodBase,damagedBase,basePrice,...(priceFactor!==undefined?{priceFactor}:{}),reason}))})});setOrder(undefined);setData(undefined);setNotice('Realisasi tersimpan dan menunggu persetujuan admin.');setData(await request('realization') as Snapshot);});
 return <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-lg font-semibold">Realisasi penerimaan</h1><button className={button} disabled={busy} onClick={()=>{if(!order||window.confirm('Buang pemeriksaan belum tersimpan?'))void load();}}>Muat daftar realisasi</button></div>
 {error&&<p role="alert" className="text-red-800">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {!order&&data?.orders.map(o=>{const r=o.realizations?.at(-1);return <div className="space-y-2" key={o.id}>{(!r||r.status==='returned')&&<button className={button} disabled={busy} onClick={()=>select(o)}>{o.poNumber} - {o.supplierName} - {r?'Revisi':'Periksa barang'}</button>}{r&&<RealizationDetails order={o} r={r}/>}</div>})}
 {!order&&data?.orders.length===0&&<p>Tidak ada PO yang tersedia.</p>}
 {order&&<form inert={busy} className="space-y-3 rounded-md border bg-white p-3" onSubmit={e=>{e.preventDefault();void submit();}}><h2 className="font-semibold">{order.poNumber} - {order.supplierName}</h2>
 {(()=>{const last=order.realizations?.at(-1);return last?.status==='returned'&&last.reviewReason?<p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Catatan admin ({last.reviewedBy||'admin'}, {last.reviewedAt?formatDateTimeID(last.reviewedAt):'-'}): {last.reviewReason}</p>:null;})()}
 <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{(['checkedBy','deliveryNoteNo','invoiceNumber','invoiceDate'] as const).map((k,i)=><label key={k} className="text-sm">{['Petugas gudang','Surat jalan','Nomor faktur','Tanggal faktur'][i]}<input className={field} required type={k==='invoiceDate'?'date':'text'} value={meta[k]} onChange={e=>setMeta(m=>({...m,[k]:e.target.value}))}/></label>)}</div>
 <div className="flex flex-wrap items-end gap-2"><label className="text-sm">Scan barcode / cari SKU atau nama<input value={query} className={field} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search();}}}/></label><button type="button" className={button} disabled={busy||!query.trim()} onClick={()=>void search()}>Scan / cari barang</button></div>
 {matches.map(p=><button type="button" className={button} key={p.id} onClick={()=>add(p)}>{p.name} | {p.sku} | Stok {p.stock} {p.unit}</button>)}
 <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Barang','PO (satuan dasar)','Qty baik','Qty rusak','Harga / satuan harga','Alasan selisih',''].map(t=><th className="p-2 border-b" key={t}>{t}</th>)}</tr></thead><tbody>{entries.map(l=><tr key={l.productId}><td className="p-2">{l.name} ({l.unit})</td><td className="p-2">{l.expected}</td>{(['goodBase','damagedBase','basePrice'] as const).map((k,i)=><td key={k} className="p-2"><input aria-label={['Qty baik','Qty rusak','Harga'][i]+' '+l.name} className={field+' min-w-24'} type="number" min="0" step="1" required value={l[k]} onChange={e=>update(l.productId,{[k]:Number(e.target.value)})}/>{k==='basePrice'&&<span className="block text-xs">per {l.priceFactor??1} {l.unit}</span>}</td>)}<td className="p-2"><input aria-label={'Alasan '+l.name} className={field+' min-w-40'} value={l.reason} onChange={e=>update(l.productId,{reason:e.target.value})}/></td><td>{l.expected===0&&<button type="button" className={button} onClick={()=>setEntries(old=>old.filter(x=>x.productId!==l.productId))}>Hapus</button>}</td></tr>)}</tbody></table></div>
 <div className="flex flex-wrap items-end gap-3">{(['discount','tax'] as const).map(k=><label key={k} className="text-sm">{k==='discount'?'Diskon':'Pajak'}<input className={field} type="number" required min="0" step="1" value={meta[k]} onChange={e=>setMeta(m=>({...m,[k]:Number(e.target.value)}))}/></label>)}<strong>Total aktual: {money(subtotal-meta.discount+meta.tax)}</strong><button type="submit" disabled={busy} className={primary}>Kirim ke admin</button></div><p className="text-xs text-[#52616E]">Nominal dibulatkan sekali per baris ke rupiah penuh; harga diisi sesuai satuan harga yang tertulis.</p></form>}
 </section>;
}
export function AdminRealization({orders,enabled,onRefresh}:{orders:PurchaseOrder[];enabled:boolean;onRefresh:()=>Promise<void>}){
 const [query,setQuery]=useState('');const [filter,setFilter]=useState('all');const [from,setFrom]=useState('');const [to,setTo]=useState('');const [reviewedBy,setReviewedBy]=useState('');const [reason,setReason]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);const lock=useRef(false);
 const filtered=orders.filter(o=>(o.poNumber+' '+o.supplierName).toLowerCase().includes(query.toLowerCase())).map(o=>({...o,realizations:o.realizations?.filter(r=>(!from||r.invoiceDate>=from)&&(!to||r.invoiceDate<=to))}));
 const review=async(o:PurchaseOrder,decision:'approved'|'returned')=>{if(lock.current||!enabled||!reviewedBy.trim()||decision==='returned'&&!reason.trim())return;if(!window.confirm('Simpan keputusan admin?'))return;lock.current=true;setBusy(true);setError('');try{
 const res=await fetch('/api/workspace',{cache:'no-store'});if(!res.ok)throw Error('Database tidak tersedia.');const data=await res.json();
 const current=(data.state?.orders as PurchaseOrder[]|undefined)?.find(x=>x.id===o.id)?.realizations?.at(-1);if(current?.id!==o.realizations?.at(-1)?.id||current?.status!=='pending')throw Error('Pengajuan berubah. Muat ulang halaman.');
 const saved=await fetch('/api/workspace/realization-review',{method:'POST',headers:{'Content-Type':'application/json','x-workspace-client':'tester'},body:JSON.stringify({revision:data.revision,poId:o.id,decision,reviewedBy,reason})});if(!saved.ok){const result=await saved.json();throw Error(result.error??'Review gagal.');}await onRefresh();
 }catch(e){setError(e instanceof Error?e.message:'Review gagal.');}finally{lock.current=false;setBusy(false);}};
 return <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-lg font-semibold">Histori realisasi PO</h1><button className={button} disabled={busy||!enabled} onClick={()=>void onRefresh()}>Muat ulang histori</button></div><label className="block text-sm">Cari PO / Supplier<input className={field} value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="flex flex-wrap gap-2"><label className="text-sm">Status<select className={field} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Semua</option>{Object.entries(statusLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="text-sm">Tanggal faktur dari<input type="date" className={field} value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-sm">Sampai<input type="date" className={field} value={to} onChange={e=>setTo(e.target.value)}/></label></div>{error&&<p role="alert">{error}</p>}
 <div className="flex flex-wrap gap-2"><label className="text-sm">Nama admin<input className={field} value={reviewedBy} onChange={e=>setReviewedBy(e.target.value)}/></label><label className="text-sm">Catatan keputusan<input className={field} value={reason} onChange={e=>setReason(e.target.value)}/></label></div>
 {filtered.flatMap(o=>(o.realizations??[]).filter(r=>filter==='all'||r.status===filter).map(r=><div key={r.id} className="space-y-2"><RealizationDetails order={o} r={r}/>{r.status==='pending'&&<div className="flex gap-2"><button className={primary} disabled={busy||!enabled||!reviewedBy.trim()} onClick={()=>void review(o,'approved')}>Setujui final</button><button className={button} disabled={busy||!enabled||!reviewedBy.trim()||!reason.trim()} onClick={()=>void review(o,'returned')}>Kembalikan ke gudang</button></div>}</div>))}
 <h2 className="font-semibold">Evaluasi supplier (PO final)</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Supplier','PO final','PO kurang','PO tambah','Harga berubah','Rusak','Nominal awal','Nominal final'].map(t=><th key={t} className="border-b p-2">{t}</th>)}</tr></thead><tbody>{evaluateSuppliers(filtered.filter(o=>orders.find(x=>x.id===o.id)?.realizations?.at(-1)?.status==='approved')).sort((a,b)=>(b.shortage+b.additional)-(a.shortage+a.additional)).map(s=><tr key={s.supplierId}>{[s.supplierName,s.count,s.shortage,s.additional,s.priceChanged,s.damaged,money(s.originalTotal),money(s.finalTotal)].map((v,i)=><td className="border-b p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div></section>;
}
