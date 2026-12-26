import type { Product, POItem, PurchaseUnit } from '../types/inventory.ts';
export function unitOptions(product:Product):PurchaseUnit[]{
 const base={unit:product.unit,factor:1,barcode:product.barcode};
 const alternatives=new Map<string,PurchaseUnit>(),ambiguous=new Set<string>();
 for(const u of product.purchaseUnits??[]){
  const key=u.unit.trim().toLowerCase();
  if(!key||key===base.unit.toLowerCase()||!Number.isSafeInteger(u.factor)||u.factor<2||!Number.isSafeInteger(product.buyPrice*u.factor))continue;
  if(alternatives.has(key))ambiguous.add(key);
  alternatives.set(key,u);
 }
 for(const key of ambiguous)alternatives.delete(key);
 return [base,...alternatives.values()];
}
export function defaultPurchaseUnit(product:Product):string{
 return unitOptions(product).find(u=>u.unit===product.preferredPurchaseUnit)?.unit??product.unit;
}
export function recommendedPurchaseUnit(product:Product,baseQty:number):string{
 const preferred=unitOptions(product).find(u=>u.unit===product.preferredPurchaseUnit);
 if(!preferred||baseQty<=0)return product.unit;
 const whole=Math.floor(baseQty/preferred.factor),remainder=baseQty%preferred.factor;
 return whole>0||remainder>preferred.factor/2?preferred.unit:product.unit;
}
export function changeOrderUnit(product:Product,item:POItem,unit:string):POItem{
 const option=unitOptions(product).find(u=>u.unit===unit);
 const qty=option?orderBaseQuantity(item)/option.factor:NaN;
 if(!option||!Number.isSafeInteger(qty)||qty<=0)throw new Error('Jumlah tidak bisa dikonversi tepat. Sesuaikan Qty sebelum mengganti satuan.');
 const price=item.unitPrice*option.factor/itemFactor(item);
 if(!Number.isSafeInteger(price)||price<0||!Number.isSafeInteger(price*qty))throw new Error('Harga satuan tidak dapat dikonversi tepat. Sesuaikan harga terlebih dahulu.');
 return {...makeOrderItem(product,qty,unit),unitPrice:price};
}
export function purchaseUnitPrice(product:Product,unit:string):number|null{
 const option=unitOptions(product).find(u=>u.unit===unit);
 if(!option)return null;
 const price=product.buyPrice*option.factor;
 return Number.isSafeInteger(price)&&price>=0?price:null;
}
export function makeOrderItem(product:Product,qty:number,unit=product.unit):POItem{
 if(product.retail&&!product.retail.active)throw new Error('Master retail tidak aktif. Buka kembali katalog.');
 const option=unitOptions(product).find(u=>u.unit===unit);
 const price=purchaseUnitPrice(product,unit);
 if(!option||price===null||!Number.isSafeInteger(qty)||qty<=0||!Number.isSafeInteger(qty*option.factor)||!Number.isSafeInteger(price*qty))throw new Error('Satuan atau Qty order tidak valid.');
 return {productId:product.id,sku:product.sku,barcode:option.barcode||product.barcode,name:product.name,unit:option.unit,baseUnit:product.unit,unitFactor:option.factor,receivingUnits:unitOptions(product),unitPrice:price,orderedQty:qty};
}
export const itemBaseUnit=(i:POItem)=>i.baseUnit??i.unit;
export const itemFactor=(i:POItem)=>i.unitFactor??1;
export function orderBaseQuantity(i:POItem,quantity=i.orderedQty):number{
 const factor=itemFactor(i);
 const scaled=quantity*factor,rounded=Math.round(scaled);
 if(!Number.isSafeInteger(factor)||factor<1||!Number.isFinite(quantity)||!Number.isSafeInteger(rounded)||Math.abs(scaled-rounded)>Math.min(1e-7,Number.EPSILON*Math.max(1,Math.abs(scaled))*4))throw new Error('Qty harus dapat dikonversi tepat ke satuan dasar.');
 return rounded;
}
export function baseToOrderQuantity(i:POItem,base:number):number{
 if(!Number.isSafeInteger(base)||base<0)throw new Error('Qty dasar tidak valid.');
 const qty=base/itemFactor(i);
 if(orderBaseQuantity(i,qty)!==base)throw new Error('Konversi satuan tidak valid.');
 return qty;
}
export const remainingBaseQuantity=(i:POItem)=>Math.max(0,orderBaseQuantity(i)-orderBaseQuantity(i,i.receivedGoodQty??0)-orderBaseQuantity(i,i.damagedQty??0));
export function suggestionForUnit(p:Product,baseQty:number,unit:string):number{
 const option=unitOptions(p).find(u=>u.unit===unit);
 if(!option||!Number.isSafeInteger(baseQty)||baseQty<=0)return 0;
 const whole=Math.floor(baseQty/option.factor);
 const remainder=baseQty%option.factor;
 const qty=whole+(remainder>option.factor/2?1:0);
 return Number.isSafeInteger(qty*option.factor)?qty:0;
}
