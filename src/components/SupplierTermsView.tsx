import {useEffect,useId,useRef,useState} from 'react';
import {X} from 'lucide-react';
import type {Supplier,SupplierTerm} from '../types/inventory';
import {supplierTerm,termLabel,validTermDays} from '../utils/supplierTerms';
const field='min-h-11 rounded-md border border-[#BCC8D1] bg-white px-3 text-sm';
export function TermEditor({supplier,days,enabled,onSave}:{supplier:Pick<Supplier,'id'|'name'>;days:number|undefined;enabled:boolean;onSave:(id:string,days:number)=>boolean}){
 const [value,setValue]=useState(days===undefined?'':String(days));
 const parsed=value.trim()===''?NaN:Number(value);
 const valid=validTermDays(parsed);
 return <div className="flex flex-wrap items-end gap-2">
  <label className="min-w-28 flex-1 text-xs font-medium text-[#52616E]">Termin (hari)
   <input type="number" min={0} max={365} step={1} aria-label={'Termin '+supplier.name} placeholder="0–365" value={value} onChange={e=>setValue(e.target.value)} className={field+' mt-1 block w-full'}/>
  </label>
  <button type="button" disabled={!enabled||!valid||parsed===days} onClick={()=>onSave(supplier.id,parsed)} className="min-h-11 rounded-md bg-[#216B57] px-3 text-sm font-medium text-white disabled:opacity-50">Simpan termin</button>
  <span className="basis-full text-xs text-[#52616E]">0 = tunai / COD; {valid&&parsed>0?parsed+' hari kalender dari tanggal faktur':'isi jumlah hari sesuai kesepakatan'}.</span>
 </div>;
}
export function SupplierTermsView({suppliers,terms,enabled,loading,error,onSave}:{suppliers:Supplier[];terms:SupplierTerm[];enabled:boolean;loading:boolean;error:string;onSave:(id:string,days:number)=>boolean}){
 const [query,setQuery]=useState('');
 const [filter,setFilter]=useState('all');
 const [editing,setEditing]=useState<string|null>(null);
 const editedSupplier=suppliers.find(s=>s.id===editing);
 const visible=suppliers.filter(s=>[s.name,s.id].some(v=>v.toLowerCase().includes(query.trim().toLowerCase()))&&(filter==='all'||(supplierTerm(terms,s.id)===undefined)===(filter==='missing')));
 return <section className="space-y-4"><div><h1 className="text-2xl font-semibold">Termin Supplier</h1><p className="mt-1 text-sm text-[#52616E]">Atur kesepakatan pembayaran satu kali per supplier. Perubahan berlaku untuk PO baru.</p></div>
 {error&&<p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">Master MySQL belum tersedia. Buka ulang halaman untuk mencoba lagi.</p>}
 <div className="rounded-lg border border-[#DCE2E7] bg-white"><div className="flex flex-wrap gap-2 border-b p-3"><input aria-label="Cari supplier termin" placeholder="Cari supplier..." value={query} onChange={e=>setQuery(e.target.value)} className={field+' flex-1'}/><select aria-label="Filter termin" value={filter} onChange={e=>setFilter(e.target.value)} className={field}><option value="all">Semua supplier</option><option value="missing">Belum diatur</option><option value="configured">Sudah diatur</option></select></div>
 <p className="px-3 py-2 text-xs text-[#52616E]">{suppliers.filter(s=>supplierTerm(terms,s.id)!==undefined).length} dari {suppliers.length} supplier memiliki termin.</p>
 <div tabIndex={0} role="region" aria-label="Tabel termin supplier" className="table-scroll"><table className="w-full min-w-[440px] text-left text-sm"><thead className="bg-[#F4F6F8]"><tr><th scope="col" className="p-3">Supplier</th><th scope="col" className="p-3">Termin bayar</th><th scope="col" className="p-3">Aksi</th></tr></thead><tbody>{visible.map(s=>{const days=supplierTerm(terms,s.id);return <tr key={s.id} className="border-t align-top"><th scope="row" className="p-3 font-medium">{s.name}<span className="block text-xs font-normal text-[#52616E]">{s.id.replace(/^retail:/,'')}</span></th><td className="p-3">{termLabel(days)}</td><td className="p-3"><button type="button" disabled={!enabled} onClick={()=>setEditing(s.id)} className={field+' disabled:opacity-50'}>{days===undefined?'Atur termin':'Edit'}</button></td></tr>;})}</tbody></table></div>
 {!visible.length&&<p className="p-6 text-center text-sm text-[#52616E]">{loading?'Memuat supplier...':'Tidak ada supplier yang cocok.'}</p>}</div>{editedSupplier&&<SupplierTermPopup key={editedSupplier.id} suppliers={[editedSupplier]} terms={terms} enabled={enabled} onSave={onSave} onClose={()=>setEditing(null)}/>}</section>;
}
export function SupplierTermPopup({suppliers,terms,enabled,onSave,onClose,onContinue}:{suppliers:Pick<Supplier,'id'|'name'>[];terms:SupplierTerm[];enabled:boolean;onSave:(id:string,days:number)=>boolean;onClose:()=>void;onContinue?:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const titleId=useId();
 useEffect(()=>{const dialog=ref.current;if(!dialog)return;const trigger=document.activeElement;dialog.showModal();return()=>{if(dialog.open)dialog.close();if(trigger instanceof HTMLElement&&trigger.isConnected&&!dialog.contains(trigger))trigger.focus({preventScroll:true});};},[]);
 const missing=suppliers.filter(s=>supplierTerm(terms,s.id)===undefined);
 return <dialog ref={ref} aria-labelledby={titleId} onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();onClose();}}} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-auto rounded-lg border border-[#DCE2E7] bg-white p-0 text-[#202D35] shadow-xl backdrop:bg-[#202D35]/45">
  <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-[#DCE2E7] bg-white p-4">
   <div><h2 id={titleId} className="text-lg font-semibold">{onContinue?'Termin wajib sebelum PO':'Termin Supplier'}</h2><p className="text-xs text-[#52616E]">{onContinue?'Atur seluruh supplier sebelum melanjutkan.':'Atur kesepakatan pembayaran supplier.'}</p></div>
   <button type="button" aria-label="Tutup popup termin" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-[#E9EEF1]"><X className="h-5 w-5" aria-hidden="true"/></button>
  </div>
  <div className="divide-y divide-[#DCE2E7] px-4">{suppliers.map(s=>{const days=supplierTerm(terms,s.id);return <div key={s.id} className="space-y-2 py-4"><p className="text-sm font-semibold">{s.name}</p>{onContinue&&days!==undefined?<p className="text-sm text-[#216B57]">{termLabel(days)} · Sudah diatur</p>:<TermEditor key={s.id+':'+days} supplier={s} days={days} enabled={enabled} onSave={(id,n)=>{const ok=onSave(id,n);if(ok&&!onContinue)onClose();return ok;}}/>}</div>;})}</div>
  <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[#DCE2E7] bg-[#F7F9FA] p-4">
   {onContinue&&<p role="status" className="mr-auto text-xs text-[#52616E]">{missing.length?missing.length+' supplier belum diatur':!enabled?'Menunggu penyimpanan SQLite...':'Semua termin siap'}</p>}
   <button type="button" onClick={onClose} className="min-h-11 rounded-md border border-[#BCC8D1] bg-white px-4 text-sm">{onContinue?'Kembali':'Batal'}</button>
   {onContinue&&<button type="button" disabled={!enabled||missing.length>0} onClick={onContinue} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white disabled:opacity-50">Lanjut buat draft</button>}
  </div>
 </dialog>;
}
