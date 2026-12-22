import {useEffect,useRef,useState} from 'react';
import type {PurchaseOrder,DocumentHeader} from '../types/inventory';
import {orderDocumentNumber,orderDocumentFilename,orderDocumentVersion} from '../utils/orderDocument';
import {formatRupiah,orderTotals} from '../utils/format';

export function OrderDocumentActions({order,header,enabled}:{order:PurchaseOrder;header:DocumentHeader;enabled:boolean}){
 const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const controller=useRef<AbortController|null>(null),linkRef=useRef('');
 useEffect(()=>()=>{controller.current?.abort();if(linkRef.current)URL.revokeObjectURL(linkRef.current);},[]);
 const prepare=async()=>{
  if(busy||!enabled)return;
  setBusy(true);setMessage('');setFile(null);setUrl('');if(linkRef.current)URL.revokeObjectURL(linkRef.current);linkRef.current='';
  const abort=new AbortController();controller.current=abort;
  try{
   const r=await fetch('/api/workspace/po-pdf',{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Client':'tester'},body:JSON.stringify({poId:order.id,status:order.status,header,version:orderDocumentVersion(order,header)}),signal:abort.signal,cache:'no-store'});
   if(!r.ok){const body=await r.json();throw new Error(body.error??'PDF gagal dibuat.');}
   const blob=await r.blob();if(blob.type!=='application/pdf')throw new Error('Respons bukan PDF.');
   if(abort.signal.aborted)return;
   const next=new File([blob],orderDocumentFilename(order),{type:'application/pdf'});linkRef.current=URL.createObjectURL(next);setFile(next);setUrl(linkRef.current);
   setMessage('PDF siap dicetak atau dibagikan.');
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'PDF gagal dibuat.');}
  finally{if(!abort.signal.aborted)setBusy(false);}
 };
 const text=(order.documentHeader??header).companyName+'\n'+orderDocumentNumber(order)+'\nSupplier: '+order.supplierName+'\nTotal PO: '+formatRupiah(orderTotals(order).total)+'\n'+(order.status==='draft'?'Draft untuk konfirmasi supplier.':'Dokumen PO terlampir.');
 let shareable=false;
 if(file){try{shareable=typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[file]});}catch{shareable=false;}}
 const downloadPdf=()=>{if(!file||!url)return;const a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();};
 const shareFile=async(target:'whatsapp'|'general')=>{
  if(!file)return;
  if(!shareable){
   if(target==='whatsapp'){
    downloadPdf();
    const opened=window.open('https://wa.me/?text='+encodeURIComponent(text+'\n\nPDF '+file.name+' sudah diunduh. Lampirkan file PDF tersebut pada chat ini.'),'_blank','noopener,noreferrer');
    setMessage(opened?'Browser ini belum mendukung kirim file langsung. PDF sudah diunduh; lampirkan file itu di WhatsApp yang terbuka.':'PDF sudah diunduh. Popup WhatsApp diblokir; buka WhatsApp dan lampirkan PDF tersebut.');
   }
   return;
  }
  try{
   await navigator.share({files:[file],title:orderDocumentNumber(order),text});
   setMessage(target==='whatsapp'?'Pilih WhatsApp pada dialog berbagi; file PDF ikut terkirim.':'PDF diserahkan ke aplikasi berbagi.');
  }catch(e){
   if(e instanceof Error&&e.name==='AbortError')return;
   if(target==='whatsapp'){downloadPdf();setMessage('Gagal membuka berbagi file. PDF sudah diunduh; lampirkan manual di WhatsApp.');}
   else setMessage('Gagal berbagi file. Unduh PDF dan lampirkan manual.');
  }
 };
 return <section className="rounded-md border border-[#DCE2E7] p-3 space-y-2" aria-label="Dokumen PO">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Dokumen PO</h3><p className="text-xs text-[#52616E]">{orderDocumentNumber(order)} · {order.status==='draft'?'Draft untuk konfirmasi':'Dokumen tersimpan'}</p></div><button type="button" disabled={!enabled||busy} onClick={()=>void prepare()} className="settings-button settings-primary">{busy?'Membuat PDF...':file?'Buat ulang PDF':'Siapkan PDF'}</button></div>
  {file&&url&&enabled&&<><div className="flex flex-wrap gap-2">
    <a href={url} target="_blank" rel="noopener noreferrer" className="settings-button inline-flex items-center">Buka PDF / Cetak</a>
    <a href={url} download={file.name} className="settings-button inline-flex items-center">Unduh PDF</a>
    {shareable&&<button type="button" onClick={()=>void shareFile('general')} className="settings-button">Bagikan PDF</button>}
    {order.status!=='cancelled'&&<button type="button" onClick={()=>void shareFile('whatsapp')} className="settings-button inline-flex items-center">Kirim via WhatsApp</button>}
   </div><p className="text-xs text-[#52616E]">{shareable?'Klik Kirim via WhatsApp lalu pilih WhatsApp pada dialog berbagi; file PDF ikut terkirim, bukan hanya teks.':'Browser ini belum mendukung berbagi file langsung. Klik Kirim via WhatsApp: PDF akan diunduh otomatis dan WhatsApp terbuka; lampirkan file PDF tersebut pada chat.'}</p></>}
  {!enabled&&<p className="text-xs text-[#52616E]">Tunggu sampai perubahan PO tersimpan di SQLite.</p>}
  {message&&<p role="status" className="text-xs break-words text-[#52616E]">{message}</p>}
 </section>;
}
