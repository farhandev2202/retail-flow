import type {OrderRealization,POItem,Product,PurchaseOrder,RealizationLine} from '../src/types/inventory.ts';
import {originalOrderSnapshot} from '../src/utils/orderRealization.ts';
import {validateRealizationLines} from '../src/utils/realizationReceipt.ts';
import {realizationInvoice} from '../src/utils/realizationHistory.ts';
import {validDate} from '../src/utils/dates.ts';
import {itemFactor} from '../src/utils/units.ts';
import type {createWorkspaceStore} from './workspace.ts';
import {randomUUID} from 'node:crypto';

type Store=Pick<ReturnType<typeof createWorkspaceStore>,'read'|'save'>;
function record(input:unknown):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Data realisasi tidak valid.');
 return input as Record<string,unknown>;
}
function str(v:unknown,max:number,required=true):string{
 if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw Error('Identitas atau keterangan tidak valid.');
 return v.trim();
}
function optionalStr(v:unknown,max:number):string{
 if(v===undefined||v===null)return '';
 return str(v,max,false);
}
function integer(v:unknown):number{
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw Error('Nominal atau revisi tidak valid.');
 return v;
}
function context(db:Store,v:Record<string,unknown>){
 const revision=integer(v.revision),id=str(v.poId,200);
 const old=db.read();
 if(old.revision!==revision)throw Error('Konflik versi database. Muat ulang data.');
 const order=old.state?.orders.find(o=>o.id===id);
 if(!old.state||!order)throw Error('PO tidak ditemukan.');
 const state=old.state;
 return {order,state,save:(next:PurchaseOrder)=>db.save(revision,{...state,orders:state.orders.map(o=>o.id===id?next:o)})};
}
function invoiceUsed(state:{orders:PurchaseOrder[]},order:PurchaseOrder,number:string){
 const key=number.trim().toLowerCase();
 return state.orders.some(o=>o.supplierId===order.supplierId&&(
  (o.invoices??[]).some(i=>i.number.trim().toLowerCase()===key)||
  (o.id!==order.id&&o.realizations?.some(r=>r.status!=='returned'&&r.invoiceNumber.trim().toLowerCase()===key))
 ));
}
function validateInvoice(order:PurchaseOrder,state:{orders:PurchaseOrder[]},number:string,date:string,total:number){
 if(!number&&!date){if(total>0)throw Error('Nomor dan tanggal faktur wajib diisi.');return;}
 if(!number||!validDate(date))throw Error('Nomor dan tanggal faktur wajib diisi.');
 if(invoiceUsed(state,order,number))throw Error('Nomor faktur sudah digunakan supplier ini.');
}
function defaultPrice(item:POItem):{basePrice:number;priceFactor?:number}{
 const factor=itemFactor(item);
 if(item.unitPrice%factor===0)return {basePrice:item.unitPrice/factor};
 return {basePrice:item.unitPrice,priceFactor:factor};
}
function warehouseLines(order:PurchaseOrder,input:unknown){
 if(!Array.isArray(input))throw Error('Rincian pemeriksaan gudang tidak valid.');
 return input.map((raw:unknown)=>{
  const line=record(raw),productId=str(line.productId,200),item=order.items.find(i=>i.productId===productId);
  if(!item)throw Error('Gudang hanya dapat memeriksa barang yang ada di PO. Penambahan barang dilakukan Admin.');
  const fallback=defaultPrice(item),basePrice=line.basePrice===undefined?fallback.basePrice:line.basePrice,priceFactor=line.priceFactor===undefined?fallback.priceFactor:line.priceFactor;
  const reason=typeof line.reason==='string'&&line.reason.trim()?line.reason.trim():typeof line.note==='string'&&line.note.trim()?line.note.trim():'Hasil pengecekan gudang';
  return {productId,goodBase:line.goodBase,damagedBase:line.damagedBase,basePrice,...(priceFactor!==undefined?{priceFactor}:{}),reason};
 });
}
export function submitRealization(db:Store,input:unknown,_products:Product[]=[]){
 const v=record(input),{order,state,save}=context(db,v);
 const previous=order.realizations??[];
 if(order.status!=='sent'||order.receivingLog||order.receipts?.length||order.invoices?.length||order.corrections?.length||order.replacementReturns?.length||order.items.some(i=>i.receivedGoodQty||i.damagedQty)||(previous.length&&previous.at(-1)?.status!=='returned'))throw Error('PO tidak tersedia untuk pengajuan realisasi.');
 if(order.paymentTermDays===undefined)throw Error('Termin pembayaran PO belum tersedia.');
 const checkedBy=str(v.checkedBy,120),deliveryNoteNo=str(v.deliveryNoteNo,120);
 const warehouseNote=optionalStr(v.summaryNote,1000);
 const invoiceNumber=optionalStr(v.invoiceNumber,100),invoiceDate=optionalStr(v.invoiceDate,10);
 const fullLines=v.lines!==undefined&&Array.isArray(v.lines)&&v.lines.some(l=>l&&typeof l==='object'&&'basePrice' in (l as Record<string,unknown>))
  ? v.lines : warehouseLines(order,v.lines);
 const {lines,subtotal}=validateRealizationLines(order,[],fullLines);
 const discount=v.discount===undefined?0:integer(v.discount),tax=v.tax===undefined?0:integer(v.tax),total=subtotal-discount+tax;
 if(discount>subtotal||!Number.isSafeInteger(total)||subtotal===0&&tax!==0)throw Error('Diskon atau pajak tidak valid.');
 if(invoiceNumber||invoiceDate)validateInvoice(order,state,invoiceNumber,invoiceDate,total);
 const realization:OrderRealization={id:randomUUID(),status:'pending',submittedAt:new Date().toISOString(),checkedBy,deliveryNoteNo,invoiceNumber,invoiceDate,...(warehouseNote?{warehouseNote}:{}),original:originalOrderSnapshot(order)!,lines,subtotal,discount,tax,total};
 const saved=save({...order,realizations:[...previous,realization]});
 return {revision:saved.revision,realization};
}
export function submitWarehouseRealization(db:Store,input:unknown,products:Product[]=[]){
 const v=record(input);
 const lines=Array.isArray(v.lines)?v.lines.map(raw=>{
  const line=record(raw);
  return {productId:line.productId,goodBase:line.goodBase,damagedBase:line.damagedBase};
 }):v.lines;
 return submitRealization(db,{revision:v.revision,poId:v.poId,checkedBy:v.checkedBy,deliveryNoteNo:v.deliveryNoteNo,summaryNote:v.summaryNote,lines},products);
}
export function reviewRealization(db:Store,input:unknown,products:Product[]=[]){
 const v=record(input),{order,state,save}=context(db,v);
 const previous=order.realizations??[],last=previous.at(-1);
 if(!last||last.status!=='pending'||!['approved','returned','adjusted'].includes(String(v.decision)))throw Error('Pengajuan tidak tersedia untuk review.');
 const decision=v.decision as 'approved'|'returned'|'adjusted';
 const reviewedBy=str(v.reviewedBy,120),reviewReason=optionalStr(v.reason,1000),now=new Date().toISOString();
 if(decision==='returned'){
  if(!reviewReason)throw Error('Catatan keputusan wajib diisi untuk pengembalian.');
  const realization={...last,status:'returned' as const,reviewedBy,reviewReason,reviewedAt:now};
  const saved=save({...order,realizations:[...previous.slice(0,-1),realization]});
  return {revision:saved.revision,realization};
 }
 const parsed=v.lines===undefined?{lines:last.lines,subtotal:last.subtotal}:validateRealizationLines(order,products,v.lines);
 const {lines,subtotal}=parsed;
 const discount=v.discount===undefined?last.discount:integer(v.discount),tax=v.tax===undefined?last.tax:integer(v.tax),total=subtotal-discount+tax;
 if(discount>subtotal||!Number.isSafeInteger(total)||subtotal===0&&tax!==0)throw Error('Diskon atau pajak tidak valid.');
 const invoiceNumber=v.invoiceNumber===undefined?last.invoiceNumber:optionalStr(v.invoiceNumber,100);
 const invoiceDate=v.invoiceDate===undefined?last.invoiceDate:optionalStr(v.invoiceDate,10);
 validateInvoice(order,state,invoiceNumber,invoiceDate,total);
 if(decision==='approved'){
  const signature=(rows:RealizationLine[])=>JSON.stringify(rows.map(l=>[l.productId,l.goodBase,l.damagedBase]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  if(signature(lines)!==signature(last.lines))throw Error('Tambahan barang atau perubahan qty harus dikirim ke Gudang untuk konfirmasi.');
  const realization:OrderRealization={...last,status:'approved',lines,subtotal,discount,tax,total,invoiceNumber,invoiceDate,reviewedBy,reviewedAt:now,reviewReason};
  const invoice=realizationInvoice(order,realization);
  const saved=save({...order,status:'completed',realizations:[...previous.slice(0,-1),realization],invoices:invoice?[invoice]:[]});
  return {revision:saved.revision,realization};
 }
 const realization:OrderRealization={...last,status:'waiting_warehouse',lines,subtotal,discount,tax,total,invoiceNumber,invoiceDate,reviewedBy,reviewedAt:now,reviewReason};
 const saved=save({...order,realizations:[...previous.slice(0,-1),realization]});
 return {revision:saved.revision,realization};
}
export function confirmRealization(db:Store,input:unknown){
 const v=record(input),{order,state,save}=context(db,v);
 const previous=order.realizations??[],last=previous.at(-1);
 if(!last||last.status!=='waiting_warehouse')throw Error('Pengajuan tidak menunggu konfirmasi Gudang.');
 const now=new Date().toISOString();
 if(v.decision==='rejected'){
  const reason=str(v.reason,1000);
  const realization:OrderRealization={...last,status:'pending',reviewedBy:undefined,reviewedAt:undefined,reviewReason:undefined,warehouseNote:reason,confirmedBy:undefined,confirmedAt:undefined};
  const saved=save({...order,realizations:[...previous.slice(0,-1),realization]});
  return {revision:saved.revision,realization};
 }
 validateInvoice(order,state,last.invoiceNumber,last.invoiceDate,last.total);
 const confirmedBy=optionalStr(v.confirmedBy,120)||last.checkedBy;
 const realization:OrderRealization={...last,status:'approved',confirmedBy,confirmedAt:now};
 const invoice=realizationInvoice(order,realization);
 const saved=save({...order,status:'completed',realizations:[...previous.slice(0,-1),realization],invoices:invoice?[invoice]:[]});
 return {revision:saved.revision,realization};
}
