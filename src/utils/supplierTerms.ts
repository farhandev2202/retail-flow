import type {PurchaseOrder,SupplierTerm} from '../types/inventory.ts';
export const validTermDays=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=365;
export const supplierTerm=(terms:SupplierTerm[],id:string)=>terms.find(t=>t.supplierId===id)?.days;
export const termLabel=(days:number|undefined)=>days===undefined?'Belum diatur':days===0?'Tunai / COD':days+' hari';
export function setSupplierTerm(terms:SupplierTerm[],id:string,days:number):SupplierTerm[]{
 if(typeof id!=='string'||!id.trim()||id.length>500||!validTermDays(days))throw new Error('Termin harus 0–365 hari (0 = tunai).');
 return [...terms.filter(t=>t.supplierId!==id),{supplierId:id,days}];
}
export function requireSupplierTerm(terms:SupplierTerm[],id:string):number{
 const days=supplierTerm(terms,id);
 if(!validTermDays(days))throw new Error('Termin supplier wajib diatur sebelum membuat atau mengirim PO.');
 return days;
}
export function validateTermTransitions(previous:PurchaseOrder[],next:PurchaseOrder[],terms:SupplierTerm[]):void{
 const prior=new Map(previous.map(o=>[o.id,o]));
 for(const o of next){
  const old=prior.get(o.id);
  if(old?.paymentTermDays!==undefined&&(old.status!=='draft'||old.supplierId===o.supplierId)){
   if(o.paymentTermDays!==old.paymentTermDays||old.status!=='draft'&&o.supplierId!==old.supplierId)throw new Error('Termin snapshot PO tidak boleh berubah.');
   continue;
  }
  if(!old||old.status==='draft'&&o.status!=='cancelled'&&(o.status!=='draft'||JSON.stringify(old)!==JSON.stringify(o))){
   if(o.paymentTermDays!==requireSupplierTerm(terms,o.supplierId))throw new Error('Termin PO harus sesuai pengaturan supplier.');
  }else if(old.status!=='draft'&&o.paymentTermDays!==old.paymentTermDays)throw new Error('Termin PO historis tidak boleh diubah.');
 }
}
