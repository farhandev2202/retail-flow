import type {DocumentHeader,ReceivingLog,PurchaseOrder,ReplacementReturn,POItem} from '../types/inventory';
import {validLogo} from './companyProfile.ts';
import {DEFAULT_DOCUMENT_HEADER} from './orderDocument.ts';
import {formatDateTimeID} from './format.ts';
import {quantityText} from './receivingUnits.ts';

const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));
const qty=(n:number)=>n.toLocaleString('id-ID',{maximumFractionDigits:6});
export function auxiliaryDocumentHtml(title:string,header:DocumentHeader,fields:[string,string][],columns:string[],rows:string[][],note:string){
 const h=header;
 const image=h.showLogo!==false&&h.logo&&validLogo(h.logo)?'<img alt="" src="'+esc(h.logo)+'" style="width:55px;height:55px;object-fit:contain;flex-shrink:0">':'';
 const identity=[h.branch,h.address,h.contact,h.email,h.showNpwp&&h.npwp?'NPWP: '+h.npwp:''].filter(Boolean).map(s=>'<p>'+esc(s)+'</p>').join('');
 return '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><title>'+esc(title)+'</title><style>@page{size:A4;margin:14mm}body{margin:0;color:#111;font:11pt Arial,sans-serif}*{box-sizing:border-box}header{border-bottom:1.4px solid #333;padding-bottom:12px;display:flex;gap:24px;justify-content:space-between}header>div{min-width:0}.identity{display:flex;gap:10px;align-items:flex-start}.identity>div{min-width:0}h1,h2{font-size:16pt;margin:0 0 5px;overflow-wrap:anywhere}p{margin:3px 0;overflow-wrap:anywhere}dl{display:grid;grid-template-columns:130px minmax(0,1fr);gap:6px;margin:16px 0}dd{margin:0;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;padding:7px 5px;border-bottom:1px solid #999;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}.note{margin-top:16px;white-space:pre-wrap;overflow-wrap:anywhere}.sign{margin-top:28px;display:flex;gap:30px;justify-content:space-between;break-inside:avoid}.sign div{width:42%;text-align:center;padding-top:40px;border-bottom:1px solid #333}@media screen{body{max-width:210mm;margin:16px auto;padding:14mm;background:white}html{background:#eee}}</style></head><body><header><div class="identity">'+image+'<div><h2>'+esc(h.companyName)+'</h2>'+identity+'</div></div><h1>'+esc(title)+'</h1></header><dl>'+fields.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl><table><thead><tr>'+columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table><p class="note">'+esc(note)+'</p><section class="sign"><div>Petugas / tanda tangan</div><div>Supplier / tanda tangan</div></section></body></html>';
}
export function receiptDocumentHtml(o:Pick<PurchaseOrder,'poNumber'|'supplierName'|'documentHeader'|'corrections'>&{items:Pick<POItem,'productId'|'name'|'sku'|'unit'>[]},r:ReceivingLog){
 const rows=(r.items??[]).map(l=>{const i=o.items.find(i=>i.productId===l.productId);return [i?.name??l.productId,i?.sku??'-',qty(l.goodQty),qty(l.damagedQty),i?.unit??'-'];});
 return auxiliaryDocumentHtml('BUKTI PENERIMAAN',o.documentHeader??DEFAULT_DOCUMENT_HEADER,[['Nomor PO',o.poNumber],['Supplier',o.supplierName],['Surat jalan',r.deliveryNoteNo],['Diperiksa',formatDateTimeID(r.checkedAt)+' WIB'],['Petugas',r.checkedBy],['Hasil awal',r.hasDiscrepancy?'Ada selisih':'Sesuai']],['Barang','Kode','Baik','Rusak','Satuan'],rows,[r.summaryNote,!r.items?'Histori lama tidak memiliki rincian per barang.':'','Dokumen ini menunjukkan pemeriksaan awal, bukan faktur supplier.',o.corrections?.length?'PO memiliki riwayat koreksi. Periksa riwayat penerimaan untuk nilai terkini.':''].filter(Boolean).join('\n'));
}
export function returnDocumentHtml(o:PurchaseOrder,r:ReplacementReturn){
 const item=o.items.find(i=>i.productId===r.productId);
 const result=r.closure?'Ditutup tanpa pengganti':r.status==='requested'?'Menunggu dikirim':r.status==='sent'?'Menunggu pengganti':'Pengganti diterima';
 return auxiliaryDocumentHtml('BUKTI RETUR SUPPLIER',o.documentHeader??DEFAULT_DOCUMENT_HEADER,[['Nomor PO',o.poNumber],['Supplier',o.supplierName],['Bukti retur',r.reference],['Tanggal',formatDateTimeID(r.createdAt)+' WIB'],['Status',result]],['Barang','Kode','Qty retur'],[[item?.name??r.productId,item?.sku??'-',item?quantityText(item,r.qty):qty(r.qty)]],[r.reason,r.replacementReference?'Bukti pengganti: '+r.replacementReference:'',r.closure?'Bukti penutupan: '+r.closure.reference+' - '+r.closure.reason:''].filter(Boolean).join('\n'));
}
export function openPrintableDocument(html:string){
 const popup=window.open('','_blank');
 if(!popup)return false;
 popup.opener=null;popup.document.open();popup.document.write(html);popup.document.close();popup.focus();
 void Promise.all([...popup.document.images].map(img=>img.decode().catch(()=>{}))).then(()=>{if(!popup.closed)popup.print();});
 return true;
}
