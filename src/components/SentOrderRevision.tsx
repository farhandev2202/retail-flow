import {useState} from 'react';
import type {PurchaseOrder} from '../types/inventory';
import {itemBaseUnit,itemFactor,orderBaseQuantity} from '../utils/units';
import {formatRupiah,orderTotals} from '../utils/format';
import {reviseSentOrder,type OrderRevisionInput} from '../utils/orderRevision';

export function SentOrderRevision({po,onSave,onClose}:{po:PurchaseOrder;onSave:(input:OrderRevisionInput)=>boolean;onClose:()=>void}){
 const [values,setValues]=useState(()=>Object.fromEntries(po.items.map(i=>[i.productId,{qty:String(orderBaseQuantity(i)),price:Number.isInteger(i.unitPrice/itemFactor(i))?String(i.unitPrice/itemFactor(i)):''}])));
 const [discount,setDiscount]=useState(String(orderTotals(po).discount));
 const [tax,setTax]=useState(String(orderTotals(po).tax));
 const [reason,setReason]=useState('');
 const [error,setError]=useState('');
 const parse=(v:string)=>v.trim()===''?NaN:Number(v);
 const lines=po.items.map(i=>({productId:i.productId,baseQty:parse(values[i.productId].qty),basePrice:parse(values[i.productId].price)}));
 const subtotal=lines.reduce((s,l)=>s+(l.baseQty===0?0:l.baseQty*l.basePrice),0);
 const total=subtotal-parse(discount)+parse(tax);
 let validationError='';
 try{reviseSentOrder(po,{lines,discount:parse(discount),taxAmount:parse(tax),reason});}catch(e){validationError=e instanceof Error?e.message:'Koreksi tidak valid.';}
 const field='mt-1 min-h-11 w-full rounded-md border border-[#BCC8D1] bg-white px-2 text-sm tabular-nums';
 const update=(id:string,key:'qty'|'price',value:string)=>setValues(prev=>({...prev,[id]:{...prev[id],[key]:value}}));
 function save(e:React.FormEvent){
  e.preventDefault();setError('');
  const input={lines,discount:parse(discount),taxAmount:parse(tax),reason};
  try{reviseSentOrder(po,input);if(!window.confirm('Simpan koreksi PO? Daftar pengecekan gudang mengikuti jumlah dan harga baru.'))return;if(onSave(input))onClose();}
  catch(err){setError(err instanceof Error?err.message:'Koreksi gagal.');}
 }
 return <form onSubmit={save} className="space-y-4 rounded-md border border-[#BCC8D1] bg-white p-4">
  <div><h3 className="font-semibold">Koreksi PO supplier</h3><p className="mt-1 text-xs text-[#52616E]">Sesuaikan jumlah tersedia dalam satuan dasar. Isi 0 jika barang kosong. Harga per satuan dasar, bukan per dus. Pesanan awal tetap tercatat.</p></div>
  <div className="divide-y divide-[#DCE2E7]">{po.items.map(i=>{
   const v=values[i.productId],unit=itemBaseUnit(i);
   return <div key={i.productId} className="py-3"><p className="text-sm font-medium">{i.name}</p><p className="text-xs text-[#52616E]">Awal: {i.orderedQty} {i.unit} ({orderBaseQuantity(i)} {unit}) · {formatRupiah(i.unitPrice)} / {i.unit}</p>
    <div className="mt-2 grid grid-cols-2 gap-3">
      <label className="text-xs">Qty tersedia ({unit})<input aria-label={'Qty tersedia '+i.name} className={field} type="number" required min={0} max={orderBaseQuantity(i)} step={1} value={v.qty} onChange={e=>update(i.productId,'qty',e.target.value)}/></label>
      <label className="text-xs">Harga / {unit} (Rp)<input aria-label={'Harga koreksi '+i.name} className={field} type="number" required={parse(v.qty)>0} disabled={parse(v.qty)===0} min={0} step={1} value={v.price} onChange={e=>update(i.productId,'price',e.target.value)}/></label>
    </div>
    <button type="button" className="mt-2 min-h-10 text-xs font-medium text-red-800 underline" onClick={()=>update(i.productId,'qty','0')}>Barang kosong</button>
    {parse(v.qty)===0&&<span className="ml-2 text-xs text-[#52616E]">Tidak masuk penerimaan.</span>}
   </div>;
  })}</div>
  <div className="grid grid-cols-2 gap-3"><label className="text-xs">Diskon (Rp)<input className={field} type="number" min={0} step={1} required value={discount} onChange={e=>setDiscount(e.target.value)}/></label><label className="text-xs">Pajak (Rp)<input className={field} type="number" min={0} step={1} required value={tax} onChange={e=>setTax(e.target.value)}/></label></div>
  <p className="text-xs text-[#52616E]">Periksa kembali nominal diskon dan pajak sesuai konfirmasi supplier.</p>
  <label className="block text-xs">Alasan koreksi<textarea required maxLength={500} rows={2} value={reason} onChange={e=>setReason(e.target.value)} className={field}/></label>
  <div className="flex justify-between border-t pt-3 text-sm"><span>Total revisi</span><strong>{Number.isSafeInteger(total)&&total>=0?formatRupiah(total):'—'}</strong></div>
  {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
  {!error&&validationError&&<p className="text-xs text-[#7C460C]">{validationError}</p>}
  <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} className="min-h-11 rounded-md border px-4 text-sm">Batal</button><button type="submit" disabled={!!validationError} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-semibold text-white disabled:opacity-50">Simpan koreksi PO</button></div>
 </form>;
}
