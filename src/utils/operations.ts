import type { POItem, Product, PurchaseOrder, ReceivingLog } from '../types/inventory.ts';
import { openOrderIndex,indexedOpenQuantity,recommendedFromOpen } from './workflow.ts';
import { itemBaseUnit, itemFactor, orderBaseQuantity, baseToOrderQuantity,remainingBaseQuantity } from './units.ts';
import { classifyStock } from './stockClassification.ts';

type ReceiptMeta = Pick<ReceivingLog,'checkedBy'|'deliveryNoteNo'|'summaryNote'>;
const good = (i:POItem) => i.receivedGoodQty ?? 0;
const damaged = (i:POItem) => i.damagedQty ?? 0;
export {remainingBaseQuantity} from './units.ts';
export const remainingQuantity = (i:POItem) => baseToOrderQuantity(i,remainingBaseQuantity(i));
export const isOpenReceipt = (o:PurchaseOrder) => o.status==='sent'||o.status==='partial';
export const canReceiveOrder = (o:PurchaseOrder) => isOpenReceipt(o)&&!o.realizations?.length;
export const canCancelOrder = (o:PurchaseOrder) => (o.status==='draft'||o.status==='sent')&&!o.realizations?.length&&!o.receivingLog&&!o.items.some(i=>good(i)>0||damaged(i)>0);
const receiptStatus = (items:POItem[]) => items.some(i=>remainingQuantity(i)>0) ? 'partial' as const : items.some(i=>damaged(i)>0) ? 'discrepancy' as const : 'completed' as const;
export function applyReceipt(order:PurchaseOrder, lines:POItem[], meta:ReceiptMeta) {
 if (!canReceiveOrder(order)||!meta.checkedBy.trim()||!meta.deliveryNoteNo.trim()||lines.length!==order.items.length||new Set(lines.map(i=>i.productId)).size!==lines.length) throw new Error('Penerimaan tidak valid.');
 const key=meta.deliveryNoteNo.trim().toLowerCase();
 if ([...(order.receipts??[]),...(order.receivingLog?[order.receivingLog]:[])].some(r=>r.deliveryNoteNo.trim().toLowerCase()===key)||(order.replacementReturns??[]).some(r=>r.replacementReference?.trim().toLowerCase()===key)) throw new Error('Surat jalan sudah tercatat pada PO ini.');
 const stockDelta=new Map<string,number>();
 let processed=0;
 const items=order.items.map(i=>{
   const line=lines.find(l=>l.productId===i.productId);
   if(!line||line.orderedQty!==i.orderedQty||line.unit!==i.unit||line.barcode!==i.barcode||line.unitPrice!==i.unitPrice||itemBaseUnit(line)!==itemBaseUnit(i)||itemFactor(line)!==itemFactor(i)) throw new Error('Item PO berubah.');
   const g=orderBaseQuantity(i,good(line)),b=orderBaseQuantity(i,damaged(line));
   if(g<0||b<0||g+b>remainingBaseQuantity(i)) throw new Error('Qty melebihi sisa PO atau tidak valid.');
   processed+=g+b;stockDelta.set(i.productId,g);
   return {...i,receivedGoodQty:baseToOrderQuantity(i,orderBaseQuantity(i,good(i))+g),damagedQty:baseToOrderQuantity(i,orderBaseQuantity(i,damaged(i))+b),qcNote:[i.qcNote,line.qcNote].filter(Boolean).join(' | ')||undefined};
 });
 if(!processed) throw new Error('Masukkan minimal satu barang yang diperiksa.');
 const status=receiptStatus(items);
 const log={...meta,checkedAt:new Date().toISOString(),hasDiscrepancy:status!=='completed',items:lines.map(i=>({productId:i.productId,goodQty:good(i),damagedQty:damaged(i)}))};
 const next:PurchaseOrder={...order,items,status,receivingLog:log,receipts:[...(order.receipts??(order.receivingLog?[order.receivingLog]:[])),log]};
 return {order:next,stockDelta};
}
export function correctReceiptQuantity(order:PurchaseOrder, productId:string, qty:number, reason:string, checkedBy?:string) {
 const item=order.items.find(i=>i.productId===productId);
 if(!item||order.status==='cancelled'||order.status==='draft'||!reason.trim())throw new Error('Koreksi tidak valid.');
 const base=orderBaseQuantity(item,qty),previous=orderBaseQuantity(item,good(item));
 const replaced=(order.replacementReturns??[]).filter(r=>r.productId===productId&&r.status==='replaced').reduce((n,r)=>n+orderBaseQuantity(item,r.qty),0);
 const billed=(order.invoices??[]).flatMap(i=>i.lines).filter(l=>l.productId===productId).reduce((n,l)=>n+orderBaseQuantity(item,l.qty),0);
 if(base<0||base>=previous||base<replaced||base<billed)throw new Error('Koreksi tidak boleh melebihi qty baik, retur pengganti atau qty yang sudah ditagih.');
 const items=order.items.map(i=>i.productId===productId?{...i,receivedGoodQty:qty}:i);
 const next:PurchaseOrder={...order,items,status:receiptStatus(items),corrections:[...(order.corrections??[]),{productId,previous:good(item),qty,reason:reason.trim(),at:new Date().toISOString(),...(checkedBy?{checkedBy:checkedBy.trim()}: {})}]};
 return {order:next,stockDelta:new Map([[productId,base-previous]])};
}
export function stockSummary(products:Product[],orders:PurchaseOrder[]){
 const counts={empty:0,low:0,safe:0,full:0,over:0,invalid:0};
 let inventoryValue=0,estimatedOrder=0;
 const index=openOrderIndex(orders);
  for(const p of products){
   const flag=classifyStock(p.stock,p.minStock,p.maxStock);
   const valid=flag!=='invalid';
   counts[flag]++;
    const unitCost=Number.isFinite(p.retail?.sourcePrice)?p.retail!.sourcePrice:p.buyPrice;
    if(p.stock>0&&unitCost>=0)inventoryValue+=p.stock*unitCost;
    if(valid)estimatedOrder+=recommendedFromOpen(p,indexedOpenQuantity(p,index))*unitCost;
  }
  return {counts,inventoryValue,estimatedOrder};
}
export const needsSupplierAttention=(o:PurchaseOrder)=>o.status==='discrepancy'||o.items.some(i=>(i.damagedQty??0)>0)||(o.replacementReturns?.length??0)>0||(o.realizations?.at(-1)?.lines.some(l=>l.damagedBase>0||l.goodBase+l.damagedBase!==l.expectedBase)??false);
export const pendingRealizationCount=(orders:PurchaseOrder[])=>orders.filter(o=>o.realizations?.at(-1)?.status==='pending').length;
