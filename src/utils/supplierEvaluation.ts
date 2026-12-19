import type {PurchaseOrder,OrderRealization} from '../types/inventory.ts';

export function realizationComparison(r:OrderRealization){
 const original=new Map(r.original.items.map(i=>[i.productId,i]));
 const actual=new Map(r.lines.map(l=>[l.productId,l]));
 return [...new Set([...original.keys(),...actual.keys()])].map(id=>{
  const before=original.get(id),after=actual.get(id);
  const ordered=before?.baseQty??0,good=after?.goodBase??0,damaged=after?.damagedBase??0;
  const originalUnitPrice=before?before.unitPrice*before.orderedQty/before.baseQty:0;
  const originalValue=before?before.unitPrice*before.orderedQty:0;
  return {productId:id,name:before?.name??after!.name,unit:before?.baseUnit??after!.baseUnit,ordered,good,damaged,
   additional:Math.max(0,good+damaged-ordered),shortage:Math.max(0,ordered-good-damaged),
   originalValue,finalValue:after?.amount??0,priceChanged:!!before&&!!after&&after.goodBase>0&&originalUnitPrice!==after.basePrice/(after.priceFactor??1),reason:after?.reason??''};
 });
}
export function evaluateSuppliers(orders:PurchaseOrder[]){
 const groups=new Map<string,{supplierId:string;supplierName:string;count:number;shortage:number;additional:number;priceChanged:number;damaged:number;originalTotal:number;finalTotal:number}>();
 for(const o of orders){
  const r=o.realizations?.at(-1);
  if(!r||r.status!=='approved')continue;
  const rows=realizationComparison(r);
  const group=groups.get(o.supplierId)??{supplierId:o.supplierId,supplierName:o.supplierName,count:0,shortage:0,additional:0,priceChanged:0,damaged:0,originalTotal:0,finalTotal:0};
  group.count++;
  if(rows.some(l=>l.shortage>0))group.shortage++;
  if(rows.some(l=>l.additional>0))group.additional++;
  if(rows.some(l=>l.priceChanged))group.priceChanged++;
  if(rows.some(l=>l.damaged>0))group.damaged++;
  group.originalTotal+=r.original.total;
  group.finalTotal+=r.total;
  groups.set(o.supplierId,group);
 }
 return [...groups.values()].sort((a,b)=>a.supplierName.localeCompare(b.supplierName));
}
