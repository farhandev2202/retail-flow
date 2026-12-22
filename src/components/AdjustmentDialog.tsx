import {useEffect,useId,useRef,useState} from 'react';
import type {InvoiceAdjustment,SupplierInvoice} from '../types/inventory';
import {activePayments,adjustInvoice,invoicePosition,isDisputed} from '../utils/financeLedger';
import {formatRupiah} from '../utils/format';
const field='mt-1 min-h-11 w-full rounded-md border border-[#BCC8D1] bg-white px-3 text-sm';
const label={credit:'Nota kredit',refund:'Refund diterima',reverse_payment:'Koreksi pembayaran'} as const;
export function AdjustmentDialog({invoice,today,enabled,onSave,onClose}:{invoice:SupplierInvoice;today:string;enabled:boolean;onSave:(next:SupplierInvoice)=>void;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),title=useId();
 const position=invoicePosition(invoice),payments=activePayments(invoice);
 const choices=(['credit','refund','reverse_payment'] as const).filter(k=>k==='credit'?position.netInvoice>0:k==='refund'?position.refundable>0&&!isDisputed(invoice):payments.some(p=>position.paid-p.amount>=position.refund));
 const [kind,setKind]=useState<InvoiceAdjustment['kind']>(choices[0]??'credit');
 const [target,setTarget]=useState(''),[amount,setAmount]=useState(''),[date,setDate]=useState(today),[reference,setReference]=useState(''),[reason,setReason]=useState(''),[error,setError]=useState('');
 const payment=payments.find(p=>p.reference===target);
 const max=kind==='credit'?position.netInvoice:kind==='refund'?position.refundable:payment?.amount??0;
 const actual=kind==='reverse_payment'?max:Number(amount);
 const valid=!!enabled&&choices.includes(kind)&&Number.isSafeInteger(actual)&&actual>0&&actual<=max&&!!date&&!!reference.trim()&&!!reason.trim()&&(kind!=='reverse_payment'||!!target);
 useEffect(()=>{const el=ref.current;if(!el)return;const trigger=document.activeElement;el.showModal();return()=>{if(el.open)el.close();if(trigger instanceof HTMLElement&&trigger.isConnected&&!el.contains(trigger))trigger.focus({preventScroll:true});};},[]);
 function submit(e:React.FormEvent){
  e.preventDefault();setError('');
  if(!enabled||!choices.includes(kind))return;
  try{const next=adjustInvoice(invoice,{kind,date,amount:actual,reference,reason,...(kind==='reverse_payment'?{targetReference:target}:{})});onSave(next);onClose();}
  catch(e){setError(e instanceof Error?e.message:'Koreksi gagal.');}
 }
 return <dialog ref={ref} aria-labelledby={title} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-auto rounded-lg border border-[#BCC8D1] bg-white p-0 text-[#202D35] shadow-xl backdrop:bg-[#202D35]/45">
  <form onSubmit={submit} className="space-y-4 p-5">
   <div><h2 id={title} className="text-lg font-semibold">Koreksi faktur {invoice.number}</h2><p className="mt-1 text-xs text-[#52616E]">Sisa utang {formatRupiah(position.balance)} · Hak refund {formatRupiah(position.refundable)}</p></div>
   <label className="block text-xs">Jenis transaksi<select aria-label="Jenis koreksi faktur" value={kind} onChange={e=>{setKind(e.target.value as InvoiceAdjustment['kind']);setAmount('');setTarget('');setError('');}} className={field}>{choices.map(k=><option key={k} value={k}>{label[k]}</option>)}</select></label>
   <p className="text-sm text-[#52616E]">{kind==='credit'?'Nota kredit mengurangi tagihan sesuai dokumen supplier. Tidak mencatat uang masuk.':kind==='refund'?'Catat dana yang benar-benar dikembalikan supplier. Refund tidak menambah nota kredit.':'Khusus kesalahan pencatatan, bukan uang kembali. Pembayaran awal tetap tercatat; catat pembayaran benar setelah koreksi.'}</p>
   {kind==='reverse_payment'&&<label className="block text-xs">Pembayaran yang dikoreksi<select aria-label="Pembayaran dikoreksi" required value={target} onChange={e=>setTarget(e.target.value)} className={field}><option value="">Pilih bukti pembayaran</option>{payments.filter(p=>position.paid-p.amount>=position.refund).map(p=><option key={p.reference} value={p.reference}>{p.reference} · {formatRupiah(p.amount)}</option>)}</select></label>}
   <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs">Tanggal<input aria-label="Tanggal koreksi" required type="date" min={invoice.date} value={date} onChange={e=>setDate(e.target.value)} className={field}/></label><label className="text-xs">Nominal (Rp)<input aria-label="Nominal koreksi" required type="number" min={1} max={max} step={1} readOnly={kind==='reverse_payment'} value={kind==='reverse_payment'?String(max):amount} onChange={e=>setAmount(e.target.value)} className={field}/><span className="block mt-1 text-[#52616E]">Maks. {formatRupiah(max)}</span></label></div>
   <label className="block text-xs">Nomor dokumen / bukti<input aria-label="Bukti koreksi" required maxLength={100} value={reference} onChange={e=>setReference(e.target.value)} className={field}/></label>
   <label className="block text-xs">Alasan<textarea aria-label="Alasan koreksi faktur" required maxLength={500} rows={3} value={reason} onChange={e=>setReason(e.target.value)} className={field}/></label>
   {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
   <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} className="min-h-11 rounded-md border border-[#BCC8D1] px-4 text-sm">Batal</button><button type="submit" disabled={!valid} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white disabled:opacity-50">Simpan koreksi</button></div>
  </form>
 </dialog>;
}
