import type {PurchaseOrder,Product,WarehouseHistoryOrder} from '../src/types/inventory.ts';
import {applyReceipt,isOpenReceipt,correctReceiptQuantity} from '../src/utils/operations.ts';
import {receivingLine,withLiveReceivingBarcode} from '../src/utils/receivingUnits.ts';
import {orderBaseQuantity,itemBaseUnit,itemFactor,baseToOrderQuantity} from '../src/utils/units.ts';
import {orderTotals} from '../src/utils/format.ts';
import {receiptReferenceAmount} from '../src/utils/receiptPrices.ts';
import type {createWorkspaceStore} from './workspace.ts';

type Store=Pick<ReturnType<typeof createWorkspaceStore>,'read'|'save'>;
export function projectWarehouseOrders(orders:PurchaseOrder[],products:Product[]):PurchaseOrder[]{
 const byId=new Map(products.map(p=>[p.id,p]));
 return orders.filter(o=>isOpenReceipt(o)&&!o.realizations?.length).map(o=>({
  id:o.id,poNumber:o.poNumber,supplierId:o.supplierId,supplierName:o.supplierName,status:o.status,createdAt:o.createdAt,expectedDate:o.expectedDate,includeTax:o.includeTax,discount:o.discount,taxAmount:o.taxAmount,notes:o.notes,
  items:o.items.map(original=>{
   const i=withLiveReceivingBarcode(original,byId.get(original.productId));
   return {productId:i.productId,sku:i.sku,barcode:i.barcode,name:i.name,unit:i.unit,unitPrice:i.unitPrice,baseUnit:i.baseUnit,unitFactor:i.unitFactor,receivingUnits:i.receivingUnits,orderedQty:i.orderedQty,receivedGoodQty:i.receivedGoodQty,damagedQty:i.damagedQty};
  })
 }));
}
function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Data penerimaan tidak valid.');
 return value as Record<string,unknown>;
}
function str(value:unknown,max:number,required=false):string{
 if(typeof value!=='string'||value.length>max||required&&!value.trim())throw new Error('Identitas atau catatan penerimaan tidak valid.');
 return value.trim();
}
function qty(value:unknown):number{
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new Error('Qty pemeriksaan tidak valid.');
 return value;
}
export function postWarehouseReceipt(db:Store,input:unknown){
 const v=record(input),revision=qty(v.revision),id=str(v.poId,200,true);
 const old=db.read();
 if(old.revision!==revision)throw new Error('Konflik versi database. Muat ulang antrean sebelum melanjutkan.');
 const o=old.state?.orders.find(o=>o.id===id);
 if(!o||!old.state||!isOpenReceipt(o)||o.realizations?.length)throw new Error('PO tidak tersedia untuk penerimaan.');
 if(!Array.isArray(v.lines)||v.lines.length!==o.items.length)throw new Error('Item pemeriksaan tidak lengkap.');
 const lines=new Map<string,{good:number;damaged:number;note:string}>();
 for(const raw of v.lines){
  const l=record(raw),productId=str(l.productId,200,true);
  if(lines.has(productId))throw new Error('Item pemeriksaan ganda.');
  lines.set(productId,{good:qty(l.goodBase),damaged:qty(l.damagedBase),note:str(l.note,1000)});
 }
 const checked=o.items.map(i=>{
  const l=lines.get(i.productId);if(!l)throw new Error('Barang tidak sesuai PO.');
  return receivingLine(i,l.good,l.damaged,l.note);
 });
 const result=applyReceipt(o,checked,{checkedBy:str(v.checkedBy,120,true),deliveryNoteNo:str(v.deliveryNoteNo,120,true),summaryNote:str(v.summaryNote,1000)});
 const saved=db.save(revision,{...old.state,orders:old.state.orders.map(p=>p.id===id?result.order:p)});
 return {revision:saved.revision,status:result.order.status};
}

function correctionLimit(o:PurchaseOrder,i:PurchaseOrder['items'][number]){
 const minGoodBase=(o.replacementReturns??[]).filter(r=>r.productId===i.productId&&r.status==='replaced').reduce((n,r)=>n+orderBaseQuantity(i,r.qty),0);
 const goodBase=orderBaseQuantity(i,i.receivedGoodQty??0);
 const lockReason=o.realizations?.length?'PO memiliki pengajuan realisasi.':o.invoices?.length?'Sudah difakturkan. Hubungi admin.':o.status==='cancelled'||o.status==='draft'?'PO tidak dapat dikoreksi.':goodBase<=minGoodBase?'Tidak ada Qty baik yang dapat dikurangi.':'';
 return {minGoodBase,goodBase,lockReason,canCorrect:!lockReason};
}
export function projectWarehouseHistory(orders:PurchaseOrder[]):WarehouseHistoryOrder[]{
 const lastAt=(o:{receipts?:{checkedAt:string}[];realizations?:{submittedAt:string}[];corrections?:{at:string}[]})=>o.receipts?.at(-1)?.checkedAt??o.realizations?.at(-1)?.submittedAt??o.corrections?.at(-1)?.at??'';
 return orders.filter(o=>o.receipts?.length||o.receivingLog||o.corrections?.length||o.realizations?.length).map(o=>{
  const final=o.realizations?.filter(r=>r.status==='approved').at(-1),realized=new Map((final?.lines??[]).map(l=>[l.productId,l]));
  return {
   id:o.id,poNumber:o.poNumber,supplierName:o.supplierName,status:o.status,totals:orderTotals(o),documentHeader:o.documentHeader,
   ...(o.realizations?.length?{realizations:o.realizations.map(r=>({id:r.id,status:r.status,invoiceNumber:r.invoiceNumber,invoiceDate:r.invoiceDate,checkedBy:r.checkedBy,deliveryNoteNo:r.deliveryNoteNo,subtotal:r.subtotal,discount:r.discount,tax:r.tax,total:r.total,submittedAt:r.submittedAt,reviewedBy:r.reviewedBy,reviewedAt:r.reviewedAt,reviewReason:r.reviewReason}))}:{}),
   receipts:(o.receipts?.length?o.receipts:o.receivingLog?[o.receivingLog]:[]).map(r=>({checkedAt:r.checkedAt,checkedBy:r.checkedBy,deliveryNoteNo:r.deliveryNoteNo,summaryNote:r.summaryNote,hasDiscrepancy:r.hasDiscrepancy,items:r.items?.map(i=>({productId:i.productId,goodQty:i.goodQty,damagedQty:i.damagedQty}))})),
   corrections:(o.corrections??[]).map(c=>({productId:c.productId,previous:c.previous,qty:c.qty,reason:c.reason,at:c.at,checkedBy:c.checkedBy})),
   items:o.items.map(i=>{
    const line=realized.get(i.productId),goodBase=line?line.goodBase:orderBaseQuantity(i,i.receivedGoodQty??0),damagedBase=line?line.damagedBase:orderBaseQuantity(i,i.damagedQty??0);
    return {productId:i.productId,name:i.name,sku:i.sku,unit:i.unit,baseUnit:itemBaseUnit(i),unitFactor:itemFactor(i),orderedBase:orderBaseQuantity(i),unitPrice:i.unitPrice,lineTotal:i.unitPrice*i.orderedQty,...correctionLimit(o,i),goodBase,damagedBase,goodValue:receiptReferenceAmount(i,goodBase)};
   })
  };
 }).sort((a,b)=>lastAt(b).localeCompare(lastAt(a)));
}
export function postWarehouseCorrection(db:Store,input:unknown){
 const v=record(input),revision=qty(v.revision),id=str(v.poId,200,true),productId=str(v.productId,200,true);
 const old=db.read();
 if(old.revision!==revision)throw new Error('Konflik versi database. Muat ulang riwayat sebelum melanjutkan.');
 const o=old.state?.orders.find(o=>o.id===id),i=o?.items.find(i=>i.productId===productId);
 if(!old.state||!o||!i||!(o.receipts?.length||o.receivingLog))throw new Error('Riwayat penerimaan tidak ditemukan.');
 const limit=correctionLimit(o,i);
 if(!limit.canCorrect)throw new Error(limit.lockReason);
 const goodBase=qty(v.goodBase),checkedBy=str(v.checkedBy,120,true),reason=str(v.reason,1000,true);
 if(goodBase<limit.minGoodBase||goodBase>=limit.goodBase)throw new Error('Qty koreksi harus lebih kecil dari Qty baik dan tidak mengurangi barang pengganti.');
 const next=correctReceiptQuantity(o,productId,baseToOrderQuantity(i,goodBase),reason,checkedBy).order;
 const saved=db.save(revision,{...old.state,orders:old.state.orders.map(p=>p.id===id?next:p)});
 return {revision:saved.revision,status:next.status};
}
