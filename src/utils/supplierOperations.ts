import type {PurchaseOrder,SupplierInvoice,InvoiceLine,InvoicePayment,ReplacementReturn} from '../types/inventory.ts';
import {orderTotals} from './format.ts';
import {orderBaseQuantity,baseToOrderQuantity} from './units.ts';
import {invoicePosition} from './financeLedger.ts';
import {remainingQuantity} from './operations.ts';
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
import {validDate} from './dates.ts';
const same=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
export function billedQuantity(po:PurchaseOrder,id:string){
 const item=po.items.find(i=>i.productId===id);if(!item)return 0;
 return baseToOrderQuantity(item,(po.invoices??[]).flatMap(i=>i.lines).filter(l=>l.productId===id).reduce((sum,l)=>sum+orderBaseQuantity(item,l.qty),0));
}
export function invoiceAvailable(po:PurchaseOrder,id:string){
 const item=po.items.find(i=>i.productId===id);if(!item)return 0;
 return baseToOrderQuantity(item,Math.max(0,orderBaseQuantity(item,item.receivedGoodQty??0)-orderBaseQuantity(item,billedQuantity(po,id))));
}
export function expectedInvoiceAmount(po:PurchaseOrder,priorGross:number,gross:number){
 const totals=orderTotals(po),net=(v:number)=>totals.subtotal?Math.round(v/totals.subtotal*totals.total):0;
 return net(priorGross+gross)-net(priorGross);
}
export function createInvoice(orders:PurchaseOrder[],po:PurchaseOrder,input:{number:string;date:string;termDays:number;amount:number;lines:InvoiceLine[]},id:string):SupplierInvoice{
 if(po.status==='draft'||po.status==='cancelled'||!input.number.trim()||input.number.length>100||!validDate(input.date)||!Number.isSafeInteger(input.termDays)||input.termDays<0||input.termDays>365||!positive(input.amount)||!input.lines.length||new Set(input.lines.map(l=>l.productId)).size!==input.lines.length)throw new Error('Data faktur tidak valid.');
 if(po.paymentTermDays!==undefined&&input.termDays!==po.paymentTermDays)throw new Error('Termin faktur harus mengikuti snapshot PO.');
 if(orders.some(o=>o.supplierId===po.supplierId&&((o.invoices??[]).some(i=>same(i.number,input.number))||(o.realizations??[]).some(r=>r.status!=='returned'&&same(r.invoiceNumber,input.number)))))throw new Error('Nomor faktur sudah digunakan supplier ini.');
 let gross=0;
 for(const l of input.lines){const item=po.items.find(i=>i.productId===l.productId);if(!item||orderBaseQuantity(item,l.qty)<=0||orderBaseQuantity(item,l.qty)>orderBaseQuantity(item,invoiceAvailable(po,l.productId)))throw new Error('Qty faktur melebihi barang baik yang belum ditagih.');gross+=l.qty*item.unitPrice;}
 const prior=(po.invoices??[]).reduce((s,i)=>s+i.lines.reduce((n,l)=>n+l.qty*(po.items.find(x=>x.productId===l.productId)?.unitPrice??0),0),0);
 const expectedAmount=expectedInvoiceAmount(po,prior,gross);
 const due=new Date(input.date+'T00:00:00Z');due.setUTCDate(due.getUTCDate()+input.termDays);
 return {id,number:input.number.trim(),date:input.date,dueDate:due.toISOString().slice(0,10),termDays:input.termDays,amount:input.amount,expectedAmount,lines:input.lines.map(l=>({...l})),payments:[]};
}
export function approveVariance(invoice:SupplierInvoice,reason:string):SupplierInvoice{
 if(invoice.amount===invoice.expectedAmount||!reason.trim()||invoice.payments.length)throw new Error('Persetujuan selisih tidak valid.');
 return {...invoice,varianceReason:reason.trim()};
}
export function recordPayment(i:SupplierInvoice,p:InvoicePayment):SupplierInvoice{
 if(i.amount!==i.expectedAmount&&!i.varianceReason)throw new Error('Faktur berselisih. Setujui selisih terlebih dahulu.');
 if(!validDate(p.date)||p.date<i.date)throw new Error('Tanggal pembayaran tidak valid atau mendahului tanggal faktur.');
 if(!positive(p.amount))throw new Error('Nominal pembayaran tidak valid.');
 if(p.amount>invoicePosition(i).balance)throw new Error('Nominal pembayaran melebihi sisa tagihan.');
 if(!p.reference.trim()||p.reference.length>100)throw new Error('Bukti pembayaran wajib diisi (maks. 100 karakter).');
 if(i.payments.some(x=>same(x.reference,p.reference)))throw new Error('Bukti pembayaran sudah tercatat pada faktur ini.');
 if((i.adjustments??[]).some(x=>same(x.reference,p.reference)))throw new Error('Bukti pembayaran sudah digunakan pada koreksi faktur.');
 if((i.adjustments??[]).some(x=>x.date>p.date))throw new Error('Tanggal pembayaran mendahului koreksi faktur.');
 return {...i,payments:[...i.payments,{...p,reference:p.reference.trim()}]};
}
export function returnAvailable(po:PurchaseOrder,id:string){
 const item=po.items.find(i=>i.productId===id);if(!item)return 0;
 return baseToOrderQuantity(item,Math.max(0,orderBaseQuantity(item,item.damagedQty??0)-(po.replacementReturns??[]).filter(r=>r.productId===id&&r.status!=='replaced').reduce((sum,r)=>sum+orderBaseQuantity(item,r.qty),0)));
}
export function createReturn(po:PurchaseOrder,input:{productId:string;qty:number;reason:string;reference:string},id:string):PurchaseOrder{
 const item=po.items.find(i=>i.productId===input.productId);
 if(!item||po.status==='draft'||po.status==='cancelled'||orderBaseQuantity(item,input.qty)<=0||orderBaseQuantity(item,input.qty)>orderBaseQuantity(item,returnAvailable(po,input.productId))||!input.reason.trim()||!input.reference.trim()||(po.replacementReturns??[]).some(r=>same(r.reference,input.reference)))throw new Error('Retur melebihi barang rusak atau referensi tidak valid.');
 const r:ReplacementReturn={...input,id,reason:input.reason.trim(),reference:input.reference.trim(),status:'requested',createdAt:new Date().toISOString()};
 return {...po,replacementReturns:[...(po.replacementReturns??[]),r]};
}
export function dispatchReturn(po:PurchaseOrder,id:string):PurchaseOrder{
 const r=po.replacementReturns?.find(r=>r.id===id);if(!r||r.status!=='requested')throw new Error('Retur tidak siap dikirim.');
 return {...po,replacementReturns:po.replacementReturns!.map(x=>x.id===id?{...x,status:'sent',sentAt:new Date().toISOString()}:x)};
}
export function receiveReplacement(po:PurchaseOrder,id:string,reference:string){
 const r=po.replacementReturns?.find(r=>r.id===id),item=po.items.find(i=>i.productId===r?.productId);
 if(!r||r.status!=='sent'||r.closure||!item||orderBaseQuantity(item,r.qty)>orderBaseQuantity(item,item.damagedQty??0)||!reference.trim()||(po.replacementReturns??[]).some(x=>x.replacementReference&&same(x.replacementReference,reference))||[...(po.receipts??[]),...(po.receivingLog?[po.receivingLog]:[])].some(x=>same(x.deliveryNoteNo,reference)))throw new Error('Penggantian retur tidak valid atau sudah diterima.');
 const items=po.items.map(i=>i.productId===r.productId?{...i,receivedGoodQty:baseToOrderQuantity(i,orderBaseQuantity(i,i.receivedGoodQty??0)+orderBaseQuantity(i,r.qty)),damagedQty:baseToOrderQuantity(i,orderBaseQuantity(i,i.damagedQty??0)-orderBaseQuantity(i,r.qty))}:i);
 const status=items.some(i=>remainingQuantity(i)>0)?'partial':items.some(i=>(i.damagedQty??0)>0)?'discrepancy':'completed';
 const order:PurchaseOrder={...po,items,status,replacementReturns:po.replacementReturns!.map(x=>x.id===id?{...x,status:'replaced',replacementReference:reference.trim(),replacedAt:new Date().toISOString()}:x)};
 return {order,stockDelta:new Map([[r.productId,orderBaseQuantity(item,r.qty)]])};
}
