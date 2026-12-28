import {unitOptions,itemBaseUnit,itemFactor} from './units.ts';
import type {POItem} from '../types/inventory.ts';
import {mapRetailMaster, type RetailRow} from './retailSync.ts';
import type {Product,PurchaseOrder,SupplierTerm,CompanyProfile} from '../types/inventory.ts';

import type {SupplierStockParameters} from './minMaxAnalysis.ts';
import type {StockLimits} from './stockLimitEdit.ts';

export function applyCatalogLimits(products:Product[],limits:StockLimits):Product[]{
 if(limits.min===null||limits.max===null)return products;
 const minStock=Number(limits.min),maxStock=Number(limits.max);
 if(!Number.isFinite(minStock)||!Number.isFinite(maxStock))return products;
 return products.map(p=>{
  if(p.sku!==limits.code||p.unit!==limits.unit)return p;
  const valid=(n:number|undefined)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  const retailValid=!p.retail||(valid(p.retail.shop)&&valid(p.retail.warehouse)&&p.stock===p.retail.shop+p.retail.warehouse);
  const stockValid=valid(p.stock)&&valid(minStock)&&valid(maxStock)&&maxStock>=minStock&&retailValid;
  const manualOrder=!stockValid||!p.defaultSupplierId||!!p.baseUnitOnly;
  return {...p,minStock,maxStock,manualOrder};
 });
}

export function liveCatalog(rows:RetailRow[],at:string){
 const result=mapRetailMaster(rows,at);
 const byCode=new Map(rows.map(r=>[r.code?.trim(),r]));
 const products=result.products.map(p=>{
  const preferred=byCode.get(p.sku)?.buyUnit?.trim().toLowerCase();
  const unit=unitOptions(p).find(u=>u.unit.toLowerCase()===preferred)?.unit??p.unit;
  return {...p,preferredPurchaseUnit:unit};
 });
 return {products,skipped:result.skipped,at,total:rows.length};
}

export function transactionsOnly(state:unknown):{products:Product[];orders:PurchaseOrder[];supplierTerms?:SupplierTerm[];companyProfile?:CompanyProfile;stockParameters?:SupplierStockParameters[]}{
 if(typeof state!=='object'||state===null||!('orders' in state)||!Array.isArray(state.orders))throw new Error('Data transaksi tidak valid.');
 return {products:[],orders:state.orders,...('supplierTerms' in state?{supplierTerms:state.supplierTerms as SupplierTerm[]}:{}),...('companyProfile' in state?{companyProfile:state.companyProfile as CompanyProfile}:{}),...('stockParameters' in state?{stockParameters:state.stockParameters as SupplierStockParameters[]}:{})};
}

export function validateCurrentSelection(previous:Product[],latest:Product[],ids:string[]):void{
 const old=new Map(previous.map(p=>[p.id,p]));
 const fresh=new Map(latest.map(p=>[p.id,p]));
 const signature=(p:Product)=>JSON.stringify([p.name,p.sku,p.barcode,p.unit,p.stock,p.minStock,p.maxStock,p.buyPrice,p.defaultSupplierId,p.retail?.supplierName,p.retail?.shop,p.retail?.warehouse,p.purchaseUnits??[],p.preferredPurchaseUnit??p.unit,p.manualOrder??false,p.baseUnitOnly??false]);
 for(const id of new Set(ids)){
  const a=old.get(id),b=fresh.get(id);
  if(!a||!b||signature(a)!==signature(b))throw new Error('Data barang berubah atau tidak tersedia. Muat ulang halaman atau buka kembali katalog, lalu periksa pesanan.');
 }
}

export function validateDraftMaster(items:POItem[],products:Product[]):void{
 const byId=new Map(products.map(p=>[p.id,p]));
 for(const i of items){
  const p=byId.get(i.productId);
  const u=p&&unitOptions(p).find(u=>u.unit===i.unit);
  const units=p?unitOptions(p):[];
  const signature=(u:{unit:string;factor:number;barcode?:string})=>JSON.stringify([u.unit,u.factor,u.barcode??null]);
  if(!p||p.retail?.active===false||p.name!==i.name||p.sku!==i.sku||p.unit!==itemBaseUnit(i)||!u||u.factor!==itemFactor(i)||i.barcode!==(u.barcode||p.barcode)||!i.receivingUnits||i.receivingUnits.length!==units.length||new Set(i.receivingUnits.map(signature)).size!==units.length||!units.every(u=>i.receivingUnits!.some(v=>signature(u)===signature(v))))throw new Error('Master atau satuan '+i.name+' berubah/tidak tersedia. Periksa kembali draft sebelum mengirim.');
 }
}
