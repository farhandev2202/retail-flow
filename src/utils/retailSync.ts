import type {Product,Supplier} from '../types/inventory.ts';
export interface RetailRow {code:string|null;barcode:string|null;name:string|null;supplierCode:string|null;supplier:string|null;unit:string;units:Record<string,number>;barcodes?:Record<string,string>;buyUnit:string|null;shop:number|null;warehouse:number|null;stock:number|null;min:number|null;max:number|null;price:number|null}
const validQty=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function mapRetailMaster(rows:RetailRow[],at:string){
 const products:Product[]=[],skipped:{code:string;name:string;reason:string}[]=[];
 const seen=new Set<string>(),codes=new Set<string>();
 for(const r of rows){
  const code=r.code?.trim()??'',barcode=r.barcode?.trim()??'',name=r.name?.trim()??'',supplier=r.supplier?.trim()??'',supplierCode=r.supplierCode?.trim()??'';
  const id='retail:'+code,reject=(reason:string)=>skipped.push({code,name,reason});
  if(!code||!name||!barcode||!r.unit){reject('Identitas barang atau satuan tidak lengkap');continue;}
  if(r.shop===null||r.warehouse===null||r.stock===null||r.min===null||r.max===null||![r.shop,r.warehouse,r.stock,r.min,r.max].every(Number.isFinite)){reject('Stok atau Min/Max tidak tersedia');continue;}
  const stockValid=[r.shop,r.warehouse,r.stock,r.min,r.max].every(validQty)&&r.stock===r.shop+r.warehouse&&r.max>=r.min;
  const baseUnitOnly=r.units[r.unit]!==1;
  const hasSupplier=!!supplier&&!!supplierCode;
  if(r.price===null||!Number.isFinite(r.price)||r.price<=0||!Number.isSafeInteger(Math.round(r.price))||Math.round(r.price)<1){reject('Harga beli tidak valid');continue;}
  if(seen.has(id)||codes.has(barcode.toLowerCase())){reject('Konflik kode atau barcode');continue;}
  const purchaseUnits=(baseUnitOnly?[]:Object.entries(r.units)).filter(([unit,factor])=>unit!==r.unit&&validQty(factor)&&factor>=2&&Number.isSafeInteger(factor*Math.round(r.price!))).slice(0,3).map(([unit,factor])=>({unit,factor,...(r.barcodes?.[unit]?{barcode:r.barcodes[unit]}:{})}));
  products.push({id,sku:code,barcode,name,category:'Lainnya',unit:r.unit,stock:r.stock,minStock:r.min,maxStock:r.max,buyPrice:Math.round(r.price),defaultSupplierId:hasSupplier?'retail:'+supplierCode:'',purchaseUnits,...(!stockValid||!hasSupplier||baseUnitOnly?{manualOrder:true}:{}),...(baseUnitOnly?{baseUnitOnly:true}:{}),retail:{code,supplierName:supplier,shop:r.shop,warehouse:r.warehouse,sourcePrice:r.price,syncedAt:at,active:true,movements:[]}});
  seen.add(id);codes.add(barcode.toLowerCase());
 }
 return {products,skipped};
}
export function catalogSuppliers(products:Product[],local:Supplier[]):Supplier[]{
 const map=new Map(local.map(s=>[s.id,s]));
 for(const p of products)if(p.retail&&p.defaultSupplierId)map.set(p.defaultSupplierId,{id:p.defaultSupplierId,name:p.retail.supplierName,category:'Retail',contactPerson:'',phone:'',leadTimeDays:0});
 return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
