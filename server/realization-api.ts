import type {Product,PurchaseOrder} from '../src/types/inventory.ts';
import {originalOrderSnapshot} from '../src/utils/orderRealization.ts';
import {validateRealizationLines} from '../src/utils/realizationReceipt.ts';
import {realizationInvoice} from '../src/utils/realizationHistory.ts';
import {validDate} from '../src/utils/dates.ts';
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
export function submitRealization(db:Store,input:unknown,products:Product[]){
 const v=record(input),{order,state,save}=context(db,v);
 const previous=order.realizations??[];
 if(order.status!=='sent'||order.receivingLog||order.receipts?.length||order.invoices?.length||order.corrections?.length||order.replacementReturns?.length||order.items.some(i=>i.receivedGoodQty||i.damagedQty)||(previous.length&&previous.at(-1)?.status!=='returned'))throw Error('PO tidak tersedia untuk pengajuan realisasi.');
 if(order.paymentTermDays===undefined)throw Error('Termin pembayaran PO belum tersedia.');
 const checkedBy=str(v.checkedBy,120),deliveryNoteNo=str(v.deliveryNoteNo,120),invoiceNumber=str(v.invoiceNumber,100),invoiceDate=str(v.invoiceDate,10);
 if(!validDate(invoiceDate))throw Error('Tanggal faktur tidak valid.');
 const key=invoiceNumber.toLowerCase();
 if(state.orders.some(o=>o.supplierId===order.supplierId&&((o.invoices??[]).some(i=>i.number.trim().toLowerCase()===key)||(o.id!==order.id&&o.realizations?.some(r=>r.status!=='returned'&&r.invoiceNumber.toLowerCase()===key)))))throw Error('Nomor faktur sudah digunakan supplier ini.');
 const {lines,subtotal}=validateRealizationLines(order,products,v.lines);
 const discount=integer(v.discount),tax=integer(v.tax),total=subtotal-discount+tax;
 if(discount>subtotal||!Number.isSafeInteger(total)||subtotal===0&&tax!==0)throw Error('Diskon atau pajak tidak valid.');
 const realization:NonNullable<PurchaseOrder['realizations']>[number]={id:randomUUID(),status:'pending',submittedAt:new Date().toISOString(),checkedBy,deliveryNoteNo,invoiceNumber,invoiceDate,original:originalOrderSnapshot(order)!,lines,subtotal,discount,tax,total};
 const saved=save({...order,realizations:[...previous,realization]});
 return {revision:saved.revision,realization};
}
export function reviewRealization(db:Store,input:unknown){
 const v=record(input),{order,save}=context(db,v);
 const previous=order.realizations??[],last=previous.at(-1);
 if(!last||last.status!=='pending'||(v.decision!=='approved'&&v.decision!=='returned'))throw Error('Pengajuan tidak tersedia untuk review.');
 const reviewedBy=str(v.reviewedBy,120),reviewReason=str(v.reason,1000,v.decision==='returned');
 const realization={...last,status:v.decision,reviewedBy,reviewReason,reviewedAt:new Date().toISOString()} as typeof last;
 const invoice=realizationInvoice(order,realization);
 const saved=save({...order,realizations:[...previous.slice(0,-1),realization],...(realization.status==='approved'?{status:'completed' as const,invoices:invoice?[invoice]:[]}:{})});
 return {revision:saved.revision,realization};
}
