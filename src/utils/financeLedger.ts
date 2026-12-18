import type {InvoiceAdjustment,PurchaseOrder,SupplierInvoice} from '../types/inventory.ts';
import {approveVariance,recordPayment} from './supplierOperations.ts';
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
import {validDate} from './dates.ts';
const text=(s:unknown,max=500):s is string=>typeof s==='string'&&!!s.trim()&&s.trim().length<=max;
const key=(s:string)=>s.trim().toLowerCase();
export function invoicePosition(i:SupplierInvoice){
 const events=i.adjustments??[];
 const sum=(kind:InvoiceAdjustment['kind'])=>events.filter(e=>e.kind===kind).reduce((n,e)=>n+e.amount,0);
 const credit=sum('credit'),refund=sum('refund'),paid=i.payments.reduce((n,p)=>n+p.amount,0)-sum('reverse_payment');
 const netInvoice=i.amount-credit,netCash=paid-refund;
 return {credit,netInvoice,paid,refund,balance:Math.max(0,netInvoice-netCash),refundable:Math.max(0,netCash-netInvoice)};
}
export const activePayments=(i:SupplierInvoice)=>i.payments.filter(p=>!(i.adjustments??[]).some(a=>a.kind==='reverse_payment'&&key(a.targetReference??'')===key(p.reference)));
export const isDisputed=(i:SupplierInvoice)=>i.amount!==i.expectedAmount&&!i.varianceReason;
export function adjustInvoice(i:SupplierInvoice,input:Omit<InvoiceAdjustment,'paymentCount'>):SupplierInvoice{
 const events=i.adjustments??[],p=invoicePosition(i);
 if(!['credit','refund','reverse_payment'].includes(input.kind)||!positive(input.amount)||!text(input.reference,100)||!text(input.reason)||!validDate(input.date)||input.date<i.date||events.some(e=>key(e.reference)===key(input.reference)||e.date>input.date)||i.payments.some(e=>key(e.reference)===key(input.reference)||e.date>input.date))throw new Error('Data koreksi tidak valid, tanggal mendahului transaksi, atau referensi ganda.');
 if(input.kind!=='reverse_payment'&&input.targetReference!==undefined)throw new Error('Referensi pembayaran hanya untuk koreksi pembayaran.');
 if(input.kind==='credit'&&input.amount>p.netInvoice)throw new Error('Nota kredit melebihi tagihan bersih.');
 if(input.kind==='refund'&&(isDisputed(i)||input.amount>p.refundable))throw new Error('Refund hanya untuk kelebihan pembayaran yang terverifikasi.');
 let targetReference:string|undefined;
 if(input.kind==='reverse_payment'){
  const payment=activePayments(i).find(x=>key(x.reference)===key(input.targetReference??''));
  if(!payment||payment.amount!==input.amount||p.paid-input.amount<p.refund)throw new Error('Koreksi harus membalik satu pembayaran aktif secara penuh dan tidak boleh melebihi kas bersih.');
  targetReference=payment.reference;
 }
 const event:InvoiceAdjustment={kind:input.kind,date:input.date,amount:input.amount,reference:input.reference.trim(),reason:input.reason.trim(),paymentCount:i.payments.length,...(targetReference?{targetReference}:{})};
 return {...i,adjustments:[...events,event]};
}
export function replayInvoiceLedger(base:SupplierInvoice,stored:SupplierInvoice):SupplierInvoice{
 let next=base;
 if(stored.varianceReason!==undefined)next=approveVariance(next,stored.varianceReason);
 if(stored.adjustments!==undefined&&!Array.isArray(stored.adjustments))throw Error('Histori koreksi faktur tidak valid.');
 let index=0;
 for(const a of stored.adjustments??[]){
  if(!Number.isSafeInteger(a.paymentCount)||a.paymentCount<index||a.paymentCount>stored.payments.length)throw Error('Urutan koreksi faktur tidak valid.');
  while(index<a.paymentCount)next=recordPayment(next,stored.payments[index++]);
  next=adjustInvoice(next,a);
 }
 while(index<stored.payments.length)next=recordPayment(next,stored.payments[index++]);
 return stored.adjustments?.length===0?{...next,adjustments:[]}:next;
}
export function financeSummary(orders:PurchaseOrder[],today:string){
 const result={payable:0,dueToday:0,overdue:0,disputed:0,refundable:0,refunds:0,credits:0,paid:0,overdueCount:0};
 for(const i of orders.flatMap(o=>o.invoices??[])){
  const p=invoicePosition(i);
  result.refunds+=p.refund;result.credits+=p.credit;result.paid+=p.paid-p.refund;
  if(isDisputed(i)){result.disputed+=p.balance;continue;}
  result.payable+=p.balance;result.refundable+=p.refundable;
  if(i.dueDate===today)result.dueToday+=p.balance;
  if(i.dueDate<today&&p.balance>0){result.overdue+=p.balance;result.overdueCount++;}
 }
 return result;
}
export function closeReturn(po:PurchaseOrder,id:string,reference:string,reason:string,at=new Date().toISOString()):PurchaseOrder{
 const r=po.replacementReturns?.find(x=>x.id===id);
 if(!r||r.status!=='sent'||r.closure||!text(reference,100)||!text(reason)||!Number.isFinite(Date.parse(at))||Date.parse(at)<Date.parse(r.sentAt??'')||po.replacementReturns?.some(x=>key(x.closure?.reference??'')===key(reference)))throw new Error('Retur tidak dapat ditutup atau bukti ganda.');
 return {...po,replacementReturns:po.replacementReturns!.map(x=>x.id===id?{...x,closure:{reference:reference.trim(),reason:reason.trim(),at}}:x)};
}
