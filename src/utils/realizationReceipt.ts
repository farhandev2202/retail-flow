import type {Product,PurchaseOrder} from '../types/inventory.ts';
import {itemBaseUnit,itemFactor,remainingBaseQuantity} from './units.ts';
import {isOpenReceipt} from './operations.ts';

export interface RealizationLineInput {
 productId:string;
 goodBase:number;
 damagedBase:number;
 basePrice:number;
 priceFactor?:number;
 reason:string;
}
// ponytail: integer rupiah per price unit; round once per line, not per base unit.
export function realizationLineAmount(goodBase:number,basePrice:number,priceFactor=1):number{
 if(![goodBase,basePrice].every(n=>Number.isSafeInteger(n)&&n>=0)||!Number.isSafeInteger(priceFactor)||priceFactor<1)throw Error('Qty atau harga tidak valid.');
 const amount=(BigInt(goodBase)*BigInt(basePrice)+BigInt(priceFactor)/2n)/BigInt(priceFactor);
 if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Nominal terlalu besar.');
 return Number(amount);
}
export function realizationScanMatch(products:Product[],raw:string):{product:Product;factor:number}|undefined{
 const code=raw.trim().toLowerCase();
 if(!code)throw Error('Masukkan barcode atau SKU.');
 const matches=products.flatMap(product=>{
  const units=[{factor:1,barcode:product.barcode},...(product.purchaseUnits??[]).filter(u=>u.unit!==product.unit)];
  const exact=units.filter(u=>u.barcode?.toLowerCase()===code);
  return exact.length?exact.map(u=>({product,factor:u.factor})):product.sku.toLowerCase()===code?[{product,factor:1}]:[];
 });
 if(matches.length>1)throw Error('Barcode ambigu. Pilih barang dan isi Qty secara manual.');
 const match=matches[0];
 if(match&&(!Number.isSafeInteger(match.factor)||match.factor<1))throw Error('Konversi barcode tidak valid.');
 return match;
}
export function validateRealizationLines(order:PurchaseOrder,products:Product[],input:unknown){
 if(!isOpenReceipt(order)||!Array.isArray(input)||input.length===0||input.length>10000)throw new Error('Penerimaan tidak valid.');
 const pending=order.items.filter(i=>remainingBaseQuantity(i)>0);
 const ordered=new Map(pending.map(i=>[i.productId,i]));
 const master=new Map(products.map(p=>[p.id,p]));
 const seen=new Set<string>();
 let subtotal=0;
 const lines=input.map((raw:unknown)=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Item tidak valid.');
  const l=raw as Record<string,unknown>;
  if(Object.keys(l).some(k=>!['productId','goodBase','damagedBase','basePrice','priceFactor','reason'].includes(k)))throw new Error('Field item tidak valid.');
  const {productId,goodBase,damagedBase,basePrice,reason}=l;
  if(typeof productId!=='string'||!productId.trim()||productId.length>200||seen.has(productId)||typeof reason!=='string'||reason.length>1000)throw new Error('Identitas atau alasan tidak valid.');
  if(typeof goodBase!=='number'||typeof damagedBase!=='number'||typeof basePrice!=='number'||![goodBase,damagedBase,basePrice].every(n=>Number.isSafeInteger(n)&&n>=0))throw new Error('Qty atau harga tidak valid.');
  seen.add(productId);
  const item=ordered.get(productId),p=master.get(productId);
  if(!item&&(!p||p.retail?.active===false))throw new Error('Barang tambahan tidak tersedia di master.');
  const expected=item?remainingBaseQuantity(item):0;
  if(!item&&order.items.some(i=>i.productId===productId))throw new Error('Barang PO sudah diterima penuh.');
  const priceFactor=l.priceFactor===undefined?1:l.priceFactor;
  if(typeof priceFactor!=='number'||!Number.isSafeInteger(priceFactor)||priceFactor<1||(priceFactor!==1&&(!item||priceFactor!==itemFactor(item))))throw Error('Satuan harga tidak valid.');
  const actual=goodBase+damagedBase;
  if(!Number.isSafeInteger(actual)||(!item&&actual===0))throw new Error('Qty tidak valid.');
  if((actual!==expected||damagedBase>0||(item!==undefined&&BigInt(basePrice)*BigInt(itemFactor(item))!==BigInt(item.unitPrice)*BigInt(priceFactor)))&&!reason.trim())throw new Error('Alasan selisih wajib diisi.');
  const amount=realizationLineAmount(goodBase,basePrice,priceFactor);
  subtotal+=amount;
  if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(subtotal))throw new Error('Nominal terlalu besar.');
  return {productId,name:item?.name??p!.name,sku:item?.sku??p!.sku,baseUnit:item?itemBaseUnit(item):p!.unit,expectedBase:expected,goodBase,damagedBase,basePrice,...(l.priceFactor!==undefined?{priceFactor}:{}),reason:reason.trim(),amount};
 });
 if(pending.some(i=>!seen.has(i.productId)))throw new Error('Daftar pemeriksaan belum lengkap.');
 return {lines,subtotal};
}
