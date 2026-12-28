import {useEffect,useState} from 'react';
import {normalizeStockLimitEdit,type StockLimitEdit,type StockLimits,type StockLimitAudit} from '../utils/stockLimitEdit';
import {ModalSurface} from './ModalSurface';

type EditableRow={code:string|null;name:string|null;barcode:string|null;unit:string;min:number|null;max:number|null;supplier:string|null};
type Props={row:EditableRow;suggestion:{min:number|null;max:number|null};enabled:boolean;onClose:()=>void;onSaved:(limits:StockLimits)=>void};
const fmt=(v:number|string|null)=>v===null?'-':Number(v).toLocaleString('id-ID',{maximumFractionDigits:2});
const pair=(min:number|string|null,max:number|string|null)=>fmt(min)+' / '+fmt(max);
const statusLabel={applied:'Berhasil',pending:'Perlu verifikasi',uncertain:'Belum terverifikasi',conflict:'Konflik'};
const time=(v:string)=>new Date(v).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'short'});
const expected=(v:number|null)=>v===null?null:String(v);

export function MinMaxEditor({row,suggestion,enabled,onClose,onSaved}:Props){
 const [min,setMin]=useState(row.min===null?'':String(row.min)),[max,setMax]=useState(row.max===null?'':String(row.max));
 const [review,setReview]=useState<StockLimitEdit|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [writeAccess,setWriteAccess]=useState<'loading'|'ready'|'disabled'>('loading'),[history,setHistory]=useState<StockLimitAudit[]>([]),[historyError,setHistoryError]=useState('');
 const [blocked,setBlocked]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/retail/minmax-edit?'+new URLSearchParams({code:row.code??''}),{cache:'no-store',signal:controller.signal}).then(async r=>{
   const data=await r.json();
   if(!r.ok||!Array.isArray(data.history))throw Error('Riwayat perubahan tidak dapat dibaca.');
   if(!controller.signal.aborted){setHistory(data.history);setWriteAccess(data.enabled===true?'ready':'disabled');}
  }).catch(()=>{if(!controller.signal.aborted){setWriteAccess('disabled');setHistoryError('Riwayat atau izin edit belum dapat diperiksa.');}});
  return()=>controller.abort();
 },[row.code]);

 let draft:StockLimitEdit|null=null,validation='';
 try{draft=normalizeStockLimitEdit({code:row.code,unit:row.unit,expectedMin:expected(row.min),expectedMax:expected(row.max),min,max});}
 catch(e){validation=e instanceof Error?e.message:'Nilai Min/Max tidak valid.';}
 const canEdit=enabled&&writeAccess==='ready'&&!blocked;
 const hasSuggestion=suggestion.min!==null&&suggestion.max!==null;
 const reviewAllowed=!!draft&&canEdit;
 const dirty=min!==(row.min===null?'':String(row.min))||max!==(row.max===null?'':String(row.max));
 const change=(which:'min'|'max',v:string)=>{if(which==='min')setMin(v);else setMax(v);setReview(null);setError('');};
 async function save(){
  if(!review||!canEdit||busy)return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/retail/minmax-edit',{method:'POST',headers:{'Content-Type':'application/json','x-workspace-client':'tester'},body:JSON.stringify(review)});
   const data=await response.json();
   if(!response.ok)throw Error(data.error??'Penyimpanan MySQL gagal.');
   const result=data as StockLimits;
   if(result.code!==review.code||result.unit!==review.unit||result.min!==review.min||result.max!==review.max)throw Error('Hasil penyimpanan belum terverifikasi.');
   onSaved(result);
  }catch(e){setError(e instanceof Error?e.message:'Hasil penyimpanan belum terverifikasi.');setBlocked(true);setReview(null);}
  finally{setBusy(false);}
 }
 return <ModalSurface labelledBy="minmax-editor-title" onClose={onClose} busy={busy}>
  <div className="flex min-h-0 max-h-[85dvh] flex-col">
   <header className="flex items-start justify-between gap-3 border-b border-[#DCE2E7] p-4">
    <div className="min-w-0"><h2 id="minmax-editor-title" className="text-lg font-semibold">Edit Min/Max</h2><p className="break-words text-sm font-medium">{row.name}</p><p className="text-xs text-[#52616E]">{row.barcode||row.code} · {row.supplier||'-'} · Satuan dasar {row.unit}</p></div>
    <button type="button" className="settings-button" onClick={onClose}>Tutup</button>
   </header>
   <div className="min-h-0 overflow-y-auto space-y-4 p-4">
    <div className="stock-compare">
     <div><p className="text-xs text-[#52616E]">Min / Max saat ini</p><p className="text-lg font-semibold tabular-nums">{pair(row.min,row.max)}</p><p className="text-xs">{row.unit}</p></div>
     <div><p className="text-xs text-[#52616E]">Saran Min / Max</p><p className="text-lg font-semibold text-[#175E47] tabular-nums">{hasSuggestion?pair(suggestion.min,suggestion.max):'-'}</p><p className="text-xs">{row.unit}</p></div>
    </div>
    {writeAccess==='loading'&&<p role="status" className="text-sm text-[#52616E]">Memeriksa akses edit...</p>}
    {writeAccess==='disabled'&&<p role="status" className="rounded-md bg-[#F4F6F8] p-3 text-sm text-[#52616E]">Edit Min/Max MySQL tidak tersedia pada sesi ini. Data hanya dapat dilihat.</p>}
    {!review?<section aria-label="Nilai Min Max baru" className="space-y-3">
     <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Nilai baru ({row.unit})</h3><button type="button" className="settings-button" disabled={!canEdit||!hasSuggestion} onClick={()=>{setMin(String(suggestion.min));setMax(String(suggestion.max));setError('');}}>Gunakan saran</button></div>
     <div className="grid grid-cols-2 gap-3">
      <label className="text-sm font-medium">Min stok<input aria-label="Min stok baru" className="warehouse-field mt-1" type="number" inputMode="decimal" min={0} max="9999999999999.99" step="0.01" value={min} disabled={!canEdit} onChange={e=>change('min',e.target.value)}/></label>
      <label className="text-sm font-medium">Max stok<input aria-label="Max stok baru" className="warehouse-field mt-1" type="number" inputMode="decimal" min={0} max="9999999999999.99" step="0.01" value={max} disabled={!canEdit} onChange={e=>change('max',e.target.value)}/></label>
     </div>
     {dirty&&!draft&&<p role="alert" className="text-sm text-[#9B2C2C]">{validation}</p>}
     {draft&&(!Number.isInteger(Number(draft.min))||!Number.isInteger(Number(draft.max)))&&<p className="text-xs text-[#7C460C]">Nilai pecahan tersimpan dalam satuan dasar. Rekomendasi otomatis dapat memerlukan review manual.</p>}
    </section>:<section aria-label="Konfirmasi perubahan Min Max" className="space-y-3 rounded-md border border-[#CBD8D3] bg-[#F2F6F3] p-3">
     <h3 className="font-semibold">Konfirmasi perubahan</h3>
     <dl className="grid gap-2 text-sm"><div className="flex justify-between gap-2"><dt>Min stok</dt><dd className="font-medium tabular-nums">{fmt(review.expectedMin)} → {fmt(review.min)} {row.unit}</dd></div><div className="flex justify-between gap-2"><dt>Max stok</dt><dd className="font-medium tabular-nums">{fmt(review.expectedMax)} → {fmt(review.max)} {row.unit}</dd></div></dl>
     <p className="text-sm">Nilai ini akan langsung tersimpan ke MySQL untuk barang ini. Stok fisik, harga, dan transaksi tidak diubah.</p>
    </section>}
    {error&&<p role="alert" className="rounded-md border border-[#E7A4A4] bg-[#FFF1F1] p-3 text-sm text-[#9B2C2C]">{error} Tutup popup dan muat ulang data untuk memeriksa nilai terbaru.</p>}
    <details className="settings-details">
     <summary>Riwayat perubahan{history.length?' ('+history.length+')':''}</summary>
     {historyError?<p className="mt-2 text-sm text-[#52616E]">{historyError}</p>:!history.length?<p className="mt-2 text-sm text-[#52616E]">Belum ada catatan perubahan.</p>:<ul className="mt-2 divide-y divide-[#DCE2E7]">{history.map(h=><li key={h.id} className="py-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="text-xs text-[#52616E]">{time(h.at)} WIB</span><span className={h.status==='applied'?'font-medium text-[#175E47]':'font-medium text-[#7C460C]'}>{statusLabel[h.status]}</span></div><p className="tabular-nums">{pair(h.expectedMin,h.expectedMax)} → {pair(h.min,h.max)} {h.unit}</p></li>)}</ul>}
    </details>
   </div>
   <footer className="flex flex-wrap justify-end gap-2 border-t border-[#DCE2E7] p-3">
    <button type="button" className="settings-button" onClick={onClose}>Batal</button>
    {review?<><button type="button" className="settings-button" onClick={()=>setReview(null)}>Kembali edit</button><button type="button" className="settings-button settings-primary" disabled={!canEdit||busy} onClick={()=>void save()}>Simpan ke MySQL</button></>:<button type="button" className="settings-button settings-primary" disabled={!reviewAllowed} onClick={()=>setReview(draft)}>Tinjau perubahan</button>}
   </footer>
  </div>
 </ModalSurface>;
}
