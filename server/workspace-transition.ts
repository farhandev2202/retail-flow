import {isDeepStrictEqual} from 'node:util';
import type {Workspace} from './workspace.ts';
import type {PurchaseOrder} from '../src/types/inventory.ts';
import {applyReceipt,canCancelOrder,correctReceiptQuantity} from '../src/utils/operations.ts';
import {reviseSentOrder} from '../src/utils/orderRevision.ts';
import {orderBaseQuantity,itemFactor} from '../src/utils/units.ts';
import {createInvoice,approveVariance,recordPayment,createReturn,dispatchReturn,receiveReplacement} from '../src/utils/supplierOperations.ts';
import {adjustInvoice,closeReturn} from '../src/utils/financeLedger.ts';
import {validateTermTransitions} from '../src/utils/supplierTerms.ts';

const clean=(v:unknown)=>JSON.parse(JSON.stringify(v));
const eq=(a:unknown,b:unknown)=>a===b||(a!==undefined&&b!==undefined&&isDeepStrictEqual(clean(a),clean(b)));
const text=(v:unknown,max=500):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
import {validDate} from '../src/utils/dates.ts';
const reject=()=>{throw new Error('Perubahan transaksi tidak sah. Gunakan tindakan PO, penerimaan atau keuangan yang sesuai.');};
const last=<T>(a:T[]|undefined)=>a?.at(-1);
const appended=<T>(a:T[]|undefined,b:T[]|undefined):b is T[]=>Array.isArray(b)&&b.length===(a?.length??0)+1&&eq(a??[],b.slice(0,-1));
function noOperations(o:PurchaseOrder){
 const empty=(v:unknown)=>v===undefined||Array.isArray(v)&&v.length===0;
 return o.receivingLog===undefined&&[o.receipts,o.corrections,o.orderRevisions,o.invoices,o.replacementReturns,o.realizations].every(empty)&&o.cancelledAt===undefined&&o.cancelReason===undefined&&o.items.every(i=>!(i.receivedGoodQty??0)&&!(i.damagedQty??0)&&!i.qcNote);
}
function validDates(o:PurchaseOrder){return stamp(o.createdAt)&&validDate(o.expectedDate);}
function checkTransition(old:PurchaseOrder,next:PurchaseOrder,orders:PurchaseOrder[]){
 if(eq(old,next))return;
 if(old.realizations?.length||next.realizations?.length){
  if(old.realizations?.at(-1)?.status!=='approved'||!eq({...old,invoices:next.invoices},next))reject();
  for(const i of old.invoices??[]){
   const proposed=next.invoices?.find(x=>x.id===i.id);
   if(!proposed)continue;
   const updated=appended(i.payments,proposed.payments)?recordPayment(i,last(proposed.payments)!):appended(i.adjustments,proposed.adjustments)?adjustInvoice(i,last(proposed.adjustments)!):undefined;
   if(updated&&eq({...old,invoices:old.invoices!.map(x=>x.id===i.id?updated:x)},next))return;
  }
  reject();
 }
 if(old.id!==next.id||old.poNumber!==next.poNumber||old.createdAt!==next.createdAt||!validDates(next))reject();
 if(next.status==='cancelled'&&canCancelOrder(old)&&stamp(next.cancelledAt)&&text(next.cancelReason)&&eq({...old,status:'cancelled',cancelledAt:next.cancelledAt,cancelReason:next.cancelReason},next))return;
 if(old.status==='draft'){
  if((next.status==='draft'||next.status==='sent')&&noOperations(old)&&noOperations(next))return;
  reject();
 }
 if(old.status==='cancelled')reject();
 if(appended(old.orderRevisions,next.orderRevisions)){
  const r=last(next.orderRevisions)!;
  if(!stamp(r.at)||!text(r.reason))reject();
  const lines=old.items.map(i=>{
   const j=next.items.find(x=>x.productId===i.productId);
   return {productId:i.productId,baseQty:j?orderBaseQuantity(j):0,basePrice:j?j.unitPrice/itemFactor(j):0};
  });
  const expected=reviseSentOrder(old,{lines,discount:r.after.discount,taxAmount:r.after.taxAmount,reason:r.reason});
  expected.orderRevisions!.at(-1)!.at=r.at;
  if(eq(expected,next))return;
  reject();
 }
 const oldReceipts=old.receipts??(old.receivingLog?[old.receivingLog]:[]);
 if(appended(oldReceipts,next.receipts)){
  const r=last(next.receipts)!;
  if(!stamp(r.checkedAt)||!text(r.checkedBy)||!text(r.deliveryNoteNo)||typeof r.summaryNote!=='string'||r.summaryNote.length>2000||!Array.isArray(r.items)||r.items.length!==old.items.length||new Set(r.items.map(i=>i.productId)).size!==old.items.length)reject();
  const lines=old.items.map(i=>{
   const l=r.items!.find(x=>x.productId===i.productId);
   const j=next.items.find(x=>x.productId===i.productId);
   if(!l||!j||typeof l.goodQty!=='number'||typeof l.damagedQty!=='number')throw new Error('Rincian penerimaan tidak valid.');
   const prefix=i.qcNote?i.qcNote+' | ':'';
   const note=j.qcNote===i.qcNote?undefined:j.qcNote?.startsWith(prefix)?j.qcNote.slice(prefix.length):undefined;
   if(note!==undefined&&(!text(note,2000)))reject();
   return {...i,receivedGoodQty:l.goodQty,damagedQty:l.damagedQty,qcNote:note};
  });
  const expected=applyReceipt(old,lines,{checkedBy:r.checkedBy,deliveryNoteNo:r.deliveryNoteNo,summaryNote:r.summaryNote}).order;
  expected.receivingLog!.checkedAt=r.checkedAt;
  expected.receipts!.at(-1)!.checkedAt=r.checkedAt;
  if(eq(expected,next))return;
  reject();
 }
 if(appended(old.corrections,next.corrections)){
  const c=last(next.corrections)!;
  if(!stamp(c.at)||!text(c.reason)||typeof c.qty!=='number'||(c.checkedBy!==undefined&&(!text(c.checkedBy)||c.checkedBy.length>120)))reject();
  const expected=correctReceiptQuantity(old,c.productId,c.qty,c.reason,c.checkedBy).order;
  expected.corrections!.at(-1)!.at=c.at;
  if(eq(expected,next))return;
  reject();
 }
 if(appended(old.invoices,next.invoices)){
  const invoice=last(next.invoices)!;
  const rebuilt=createInvoice(orders,old,invoice,invoice.id);
  if(eq({...old,invoices:[...(old.invoices??[]),rebuilt]},next))return;
  reject();
 }
 for(const invoice of old.invoices??[]){
  const proposed=next.invoices?.find(i=>i.id===invoice.id);
  if(!proposed||eq(invoice,proposed))continue;
  let expected;
  if(invoice.varianceReason===undefined&&proposed.varianceReason!==undefined)expected=approveVariance(invoice,proposed.varianceReason);
  else if(appended(invoice.payments,proposed.payments))expected=recordPayment(invoice,last(proposed.payments)!);
  else if(appended(invoice.adjustments,proposed.adjustments))expected=adjustInvoice(invoice,last(proposed.adjustments)!);
  if(expected&&eq({...old,invoices:old.invoices!.map(i=>i.id===invoice.id?expected:i)},next))return;
  reject();
 }
 if(appended(old.replacementReturns,next.replacementReturns)){
  const r=last(next.replacementReturns)!;
  if(!stamp(r.createdAt))reject();
  const expected=createReturn(old,{productId:r.productId,qty:r.qty,reason:r.reason,reference:r.reference},r.id);
  expected.replacementReturns!.at(-1)!.createdAt=r.createdAt;
  if(eq(expected,next))return;
  reject();
 }
 for(const r of old.replacementReturns??[]){
  const proposed=next.replacementReturns?.find(x=>x.id===r.id);
  if(!proposed||eq(r,proposed))continue;
  let expected:PurchaseOrder|undefined;
  if(r.status==='requested'&&proposed.status==='sent'&&stamp(proposed.sentAt)){
   expected=dispatchReturn(old,r.id);
   expected.replacementReturns!.find(x=>x.id===r.id)!.sentAt=proposed.sentAt;
  }
  if(r.status==='sent'&&!r.closure&&proposed.closure)expected=closeReturn(old,r.id,proposed.closure.reference,proposed.closure.reason,proposed.closure.at);
  if(r.status==='sent'&&proposed.status==='replaced'&&stamp(proposed.replacedAt)&&text(proposed.replacementReference)){
   expected=receiveReplacement(old,r.id,proposed.replacementReference).order;
   expected.replacementReturns!.find(x=>x.id===r.id)!.replacedAt=proposed.replacedAt;
  }
  if(expected&&eq(expected,next))return;
  reject();
 }
 reject();
}
export function validateWorkspaceTransition(previous:Workspace,next:Workspace):void{
 if(next.products.length)reject();
 const prior=new Map(previous.orders.map(o=>[o.id,o]));
 const current=new Map(next.orders.map(o=>[o.id,o]));
 for(const old of previous.orders)if(!current.has(old.id))throw new Error('PO tidak boleh dihapus. Gunakan pembatalan resmi.');
 const terms=next.supplierTerms??[];
 for(const t of previous.supplierTerms??[])if(!terms.some(n=>n.supplierId===t.supplierId))throw new Error('Termin supplier tidak boleh dihapus.');
 validateTermTransitions(previous.orders,next.orders,terms);
 for(const o of next.orders){
  const old=prior.get(o.id);
  if(!old){
   if(!validDates(o)||(o.status!=='draft'&&o.status!=='sent')||!noOperations(o))reject();
  }else checkTransition(old,o,previous.orders);
 }
}
