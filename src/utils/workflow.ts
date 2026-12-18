import type { Product, PurchaseOrder, POItem } from '../types/inventory.ts';
import {catalogSuppliers} from './retailSync.ts';
import { itemBaseUnit, makeOrderItem, orderBaseQuantity,remainingBaseQuantity } from './units.ts';

const key=(id:string,unit:string)=>JSON.stringify([id,unit]);
export function openOrderIndex(orders:PurchaseOrder[],excludeId?:string,includeDraft=true){
 const index=new Map<string,number>();
 for(const o of orders){
  if(o.id===excludeId||!(o.status==='sent'||o.status==='partial'||includeDraft&&o.status==='draft'))continue;
  for(const i of o.items){
   const k=key(i.productId,itemBaseUnit(i));
   index.set(k,(index.get(k)??0)+(o.status==='draft'?orderBaseQuantity(i):remainingBaseQuantity(i)));
  }
 }
 return index;
}
export const indexedOpenQuantity=(p:Product,index:Map<string,number>)=>index.get(key(p.id,p.unit))??0;
export function incomingQuantity(product:Product,orders:PurchaseOrder[]):number{
 return indexedOpenQuantity(product,openOrderIndex(orders,undefined,false));
}
export function openOrderQuantity(product:Product,orders:PurchaseOrder[],excludeId?:string):number{
 return indexedOpenQuantity(product,openOrderIndex(orders,excludeId));
}
export function overlappingOrders(items:Pick<POItem,'productId'>[],orders:PurchaseOrder[],excludeId?:string):PurchaseOrder[]{
 const ids=new Set(items.map(i=>i.productId));
 return orders.filter(o=>o.id!==excludeId&&(o.status==='draft'||o.status==='sent'||o.status==='partial')&&o.items.some(i=>ids.has(i.productId)&&remainingBaseQuantity(i)>0));
}
export function recommendedFromOpen(product:Product,open:number):number{
 if(product.manualOrder||product.retail&&(!product.retail.active||product.retail.movements.some(m=>!m.matchedAt)))return 0;
 if(![product.stock,product.minStock,product.maxStock,open].every(n=>Number.isSafeInteger(n)&&n>=0)||product.maxStock<product.minStock)return 0;
 const projected=product.stock+open;
 if(!Number.isSafeInteger(projected))return 0;
 return Math.max(0,product.maxStock-projected);
}
export function recommendedQuantity(product:Product,orders:PurchaseOrder[],excludeId?:string):number{
 return recommendedFromOpen(product,openOrderQuantity(product,orders,excludeId));
}

export interface SelectedOrderItem {
  productId: string;
  qty: number;
  unit?:string;
  supplierId?:string;
}

export function groupSelectedOrderItems(products: Product[], selected: SelectedOrderItem[]): Map<string, POItem[]> {
  if (!selected.length) throw new Error('Pilih minimal satu barang.');
  const groups = new Map<string, POItem[]>();
  const seen = new Set<string>();
  const catalog = new Map(products.map(p => [p.id, p]));
  const knownSuppliers=new Set(catalogSuppliers(products,[]).map(s=>s.id));
  for (const {productId, qty, unit,supplierId} of selected) {
    const p = catalog.get(productId);
    if (!p || seen.has(productId) || !Number.isSafeInteger(qty) || qty <= 0) {
      throw new Error('Pilihan barang atau Qty order tidak valid.');
    }
    seen.add(productId);
    const item = makeOrderItem(p,qty,unit??p.unit);
    const supplier=p.defaultSupplierId||supplierId;
    if(!supplier||(!p.defaultSupplierId&&!knownSuppliers.has(supplier)))throw new Error('Pilih supplier untuk '+p.name+'.');
    groups.set(supplier, [...(groups.get(supplier) ?? []), item]);
  }
  return groups;
}
