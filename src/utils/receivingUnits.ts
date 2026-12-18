import type { POItem, PurchaseUnit, Product } from '../types/inventory.ts';
import { itemBaseUnit,itemFactor,orderBaseQuantity,baseToOrderQuantity,unitOptions,remainingBaseQuantity } from './units.ts';

export function receivingUnits(i:POItem):PurchaseUnit[]{
 const base=itemBaseUnit(i),factor=itemFactor(i);
 const units=i.receivingUnits??[{unit:base,factor:1,...(factor===1?{barcode:i.barcode}:{})},...(factor>1?[{unit:i.unit,factor,barcode:i.barcode===i.sku?undefined:i.barcode}]:[])];
 return units.filter(u=>Number.isSafeInteger(u.factor)&&u.factor>0);
}
export function receivingLine(i:POItem,goodBase:number,damagedBase:number,note:string):POItem{
 return {...i,receivedGoodQty:baseToOrderQuantity(i,goodBase),damagedQty:baseToOrderQuantity(i,damagedBase),qcNote:note.trim()||undefined};
}
export function scanUnit(items:POItem[],raw:string,selected:Record<string,string>){
 const code=raw.trim().toLowerCase();
 if(!code)throw new Error('Masukkan barcode atau SKU.');
 const matches=items.flatMap(i=>{
  const units=receivingUnits(i);
  const exact=units.filter(u=>u.barcode?.toLowerCase()===code);
  if(exact.length)return exact.map(u=>({productId:i.productId,...u}));
  if(i.sku.toLowerCase()===code||i.barcode.toLowerCase()===code){
   const u=units.find(u=>u.unit===(selected[i.productId]??i.unit))??units[0];
   return u?[{productId:i.productId,...u}]:[];
  }
  return [];
 });
 if(matches.length!==1)throw new Error('Barcode/SKU tidak ditemukan atau ambigu dalam PO.');
 return matches[0];
}
export function quantityText(i:POItem,qty:number):string{
 const base=orderBaseQuantity(i,qty);
 return Number.isInteger(qty)?qty+' '+i.unit:base+' '+itemBaseUnit(i);
}

export function receivingBarcode(i:POItem):string|null{
 return receivingUnits(i).find(u=>u.factor===1&&u.unit===itemBaseUnit(i))?.barcode??null;
}
export function withLiveReceivingBarcode(i:POItem,p?:Product):POItem{
 if(!p||p.id!==i.productId||p.sku!==i.sku||p.unit!==itemBaseUnit(i)||!p.barcode.trim())return i;
 if(receivingBarcode(i))return i;
 const current=unitOptions(p).find(u=>u.unit===i.unit);
 if(!current||current.factor!==itemFactor(i))return i;
 return {...i,receivingUnits:receivingUnits(i).map(u=>u.factor===1&&u.unit===p.unit?{...u,barcode:p.barcode}:u)};
}

export function incrementScanCheck<T extends {goodQty:number;damagedQty:number;touched:boolean}>(item:POItem,check:T,factor:number):T{
 const remaining=remainingBaseQuantity(item);
 if(!Number.isSafeInteger(factor)||factor<=0||!Number.isSafeInteger(check.goodQty)||!Number.isSafeInteger(check.damagedQty)||check.goodQty<0||check.damagedQty<0||check.goodQty+check.damagedQty+factor>remaining)throw new Error('Jumlah scan melebihi sisa PO.');
 return {...check,goodQty:check.goodQty+factor,touched:true};
}
