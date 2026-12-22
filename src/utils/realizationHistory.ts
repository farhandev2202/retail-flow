import type {Product,PurchaseOrder,OrderRealization,SupplierInvoice} from '../types/inventory.ts';
import {originalOrderSnapshot} from './orderRealization.ts';
import {validateRealizationLines} from './realizationReceipt.ts';
import {validDate} from './dates.ts';
import {baseToOrderQuantity} from './units.ts';

const text=(v:unknown,max:number,required=true)=>typeof v==='string'&&v.length<=max&&(!required||!!v.trim());
const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function realizationInvoice(order:PurchaseOrder,r:OrderRealization):SupplierInvoice|null{
 if(r.status!=='approved'||r.total===0)return null;
 if(!r.invoiceNumber.trim()||!validDate(r.invoiceDate))throw Error('Nomor atau tanggal faktur belum lengkap.');
 const termDays=order.paymentTermDays;
 if(termDays===undefined||!Number.isSafeInteger(termDays)||termDays<0||termDays>365)throw Error('Termin PO belum tersedia.');
 const due=new Date(r.invoiceDate+'T00:00:00Z');due.setUTCDate(due.getUTCDate()+termDays);
 return {id:r.id,number:r.invoiceNumber,date:r.invoiceDate,dueDate:due.toISOString().slice(0,10),termDays,amount:r.total,expectedAmount:r.total,lines:r.lines.filter(l=>l.goodBase>0).map(l=>{const item=order.items.find(i=>i.productId===l.productId);return {productId:l.productId,qty:item?baseToOrderQuantity(item,l.goodBase):l.goodBase};}),payments:[]};
}
export function validRealizationHistory(order:PurchaseOrder):boolean{
 if(order.realizations===undefined)return true;
 try{
  const history=order.realizations;
  if(!Array.isArray(history)||history.length>1000||order.receivingLog||order.receipts?.length||order.corrections?.length||order.replacementReturns?.length||order.items.some(i=>i.receivedGoodQty||i.damagedQty))return false;
  const last=history.at(-1);
  const final=last?.status==='approved';
  if(order.status!==(final?'completed':'sent'))return false;
  const invoice=last&&realizationInvoice(order,last);
  if(invoice?(order.invoices?.length!==1||order.invoices[0].id!==invoice.id):!!order.invoices?.length)return false;
  const original=originalOrderSnapshot(order);
  const ids=new Set<string>();
  for(let index=0;index<history.length;index++){
   const r:OrderRealization=history[index];
   if(!r||!text(r.id,200)||ids.has(r.id)||!stamp(r.submittedAt)||!text(r.checkedBy,120)||!text(r.deliveryNoteNo,120)||!text(r.invoiceNumber,100,false)||!text(r.invoiceDate,10,false)||!['pending','waiting_warehouse','approved','returned'].includes(r.status)||JSON.stringify(r.original)!==JSON.stringify(original))return false;
   if((r.invoiceNumber||r.invoiceDate)&&(!r.invoiceNumber||!validDate(r.invoiceDate)))return false;
   if(r.warehouseNote!==undefined&&!text(r.warehouseNote,1000,false))return false;
   ids.add(r.id);
   if(index<history.length-1&&r.status!=='returned')return false;
   if(r.status==='pending'){
    if(r.reviewedAt!==undefined||r.reviewedBy!==undefined||r.reviewReason!==undefined||r.confirmedBy!==undefined||r.confirmedAt!==undefined)return false;
   }else{
    if(!stamp(r.reviewedAt)||Date.parse(r.reviewedAt!)<Date.parse(r.submittedAt)||!text(r.reviewedBy,120)||!text(r.reviewReason,1000,r.status==='returned'))return false;
    if(r.status!=='approved'&&(r.confirmedBy!==undefined||r.confirmedAt!==undefined))return false;
    if((r.confirmedBy!==undefined||r.confirmedAt!==undefined)&&(!text(r.confirmedBy,120)||!stamp(r.confirmedAt)||Date.parse(r.confirmedAt!)<Date.parse(r.reviewedAt!)))return false;
   }
   if(!Array.isArray(r.lines))return false;
   const extras:Product[]=r.lines.filter(l=>!order.items.some(i=>i.productId===l.productId)).map(l=>({id:l.productId,name:l.name,sku:l.sku,unit:l.baseUnit,barcode:l.sku,buyPrice:l.basePrice,stock:0,minStock:0,maxStock:0,category:'Lainnya',defaultSupplierId:order.supplierId}));
   if(extras.some(p=>!text(p.name,500)||!text(p.sku,500)||!text(p.unit,500)))return false;
   const result=validateRealizationLines({...order,status:'sent'},extras,r.lines.map(({productId,goodBase,damagedBase,basePrice,priceFactor,reason})=>({productId,goodBase,damagedBase,basePrice,...(priceFactor!==undefined?{priceFactor}:{}),reason})));
   if(JSON.stringify(result.lines)!==JSON.stringify(r.lines)||result.subtotal!==r.subtotal||!integer(r.discount)||!integer(r.tax)||r.discount>r.subtotal||!integer(r.total)||r.total!==r.subtotal-r.discount+r.tax||(r.subtotal===0&&r.tax!==0))return false;
  }
  return true;
 }catch{return false;}
}
