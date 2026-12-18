import type {PurchaseOrder,POItem,OrderRevisionSnapshot} from '../types/inventory.ts';
import {orderBaseQuantity,itemBaseUnit,itemFactor} from './units.ts';
import {receivingUnits,receivingBarcode} from './receivingUnits.ts';
import {orderTotals,calcPOTotals} from './format.ts';

export interface OrderRevisionInput {
 lines:{productId:string;baseQty:number;basePrice:number}[];
 discount:number;
 taxAmount:number;
 reason:string;
}
export function canReviseSentOrder(po:PurchaseOrder):boolean{
 return po.status==='sent'&&!po.realizations?.length&&!po.receivingLog&&!po.receipts?.length&&!po.invoices?.length&&!po.replacementReturns?.length&&!po.corrections?.length&&!po.items.some(i=>(i.receivedGoodQty??0)>0||(i.damagedQty??0)>0);
}
export function orderRevisionSnapshot(po:PurchaseOrder):OrderRevisionSnapshot{
 const {discount,tax,total}=orderTotals(po);
 return {items:po.items.map(i=>({productId:i.productId,name:i.name,unit:i.unit,orderedQty:i.orderedQty,unitPrice:i.unitPrice,baseUnit:itemBaseUnit(i),baseQty:orderBaseQuantity(i)})),discount,taxAmount:tax,total};
}
export function reviseSentOrder(po:PurchaseOrder,input:OrderRevisionInput):PurchaseOrder{
 if(!canReviseSentOrder(po))throw new Error('Koreksi hanya untuk PO menunggu datang yang belum diterima.');
 if(!input.reason.trim()||input.reason.trim().length>500)throw new Error('Isi alasan koreksi (maks. 500 karakter).');
 const lines=new Map(input.lines.map(l=>[l.productId,l]));
 if(lines.size!==po.items.length||lines.size!==input.lines.length)throw new Error('Daftar barang koreksi tidak sesuai PO.');
 const items:POItem[]=[];
 for(const old of po.items){
  const l=lines.get(old.productId);
  if(!l||!Number.isSafeInteger(l.baseQty)||l.baseQty<0||l.baseQty>orderBaseQuantity(old))throw new Error('Qty '+old.name+' harus antara nol dan jumlah pesanan saat ini.');
  if(l.baseQty===0)continue;
  if(!Number.isSafeInteger(l.basePrice)||l.basePrice<0)throw new Error('Harga per satuan dasar '+old.name+' tidak valid.');
  const factor=itemFactor(old);
  const keepUnit=l.baseQty%factor===0;
  const unitFactor=keepUnit?factor:1;
  const unitPrice=l.basePrice*unitFactor;
  if(!Number.isSafeInteger(unitPrice)||!Number.isSafeInteger(l.baseQty*l.basePrice))throw new Error('Nominal barang terlalu besar.');
  items.push({...old,unit:keepUnit?old.unit:itemBaseUnit(old),baseUnit:itemBaseUnit(old),unitFactor,orderedQty:l.baseQty/unitFactor,unitPrice,barcode:keepUnit?old.barcode:(receivingBarcode(old)??old.sku),receivingUnits:receivingUnits(old)});
 }
 if(!items.length)throw new Error('Jika semua barang kosong, gunakan Batalkan PO.');
 calcPOTotals(items,false,input.discount,input.taxAmount);
 const next:PurchaseOrder={...po,items,includeTax:false,discount:input.discount,taxAmount:input.taxAmount};
 const before=orderRevisionSnapshot(po),after=orderRevisionSnapshot(next);
 if(JSON.stringify(before)===JSON.stringify(after))throw new Error('Tidak ada perubahan PO.');
 return {...next,orderRevisions:[...(po.orderRevisions??[]),{at:new Date().toISOString(),reason:input.reason.trim(),before,after}]};
}
