import { DatabaseSync } from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import {migrateWorkspace,readStoredWorkspace,writeRelational} from './relational-workspace.ts';
import { existsSync, mkdirSync,mkdtempSync,linkSync,rmSync } from 'node:fs';
import { dirname,join } from 'node:path';
import {orderBaseQuantity} from '../src/utils/units.ts';
import {orderRevisionSnapshot} from '../src/utils/orderRevision.ts';
import {validTermDays} from '../src/utils/supplierTerms.ts';
import type { Product, PurchaseOrder, POItem, OrderRevisionSnapshot, SupplierTerm, CompanyProfile } from '../src/types/inventory.ts';
import {replayInvoiceLedger} from '../src/utils/financeLedger.ts';
import { createInvoice } from '../src/utils/supplierOperations.ts';

import {validCompanyProfile,validDocumentHeader} from '../src/utils/companyProfile.ts';
import {validStockParameters,type SupplierStockParameters} from '../src/utils/minMaxAnalysis.ts';
import {validRealizationHistory,realizationInvoice} from '../src/utils/realizationHistory.ts';
export interface Workspace { products:Product[]; orders:PurchaseOrder[]; supplierTerms?:SupplierTerm[]; companyProfile?:CompanyProfile; stockParameters?:SupplierStockParameters[] }
const nonnegative=(v:unknown): v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=500;
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
function validReceiptLog(value:unknown,items:POItem[]){
 if(!record(value)||!stamp(value.checkedAt)||!text(value.checkedBy)||!text(value.deliveryNoteNo)||typeof value.summaryNote!=='string'||value.summaryNote.length>2000||typeof value.hasDiscrepancy!=='boolean')return false;
 if(value.items===undefined)return true;
 if(!Array.isArray(value.items)||value.items.length>items.length)return false;
 const ids=new Set(items.map(i=>i.productId)),seen=new Set<string>();
 for(const line of value.items){
  if(!record(line)||!text(line.productId)||!ids.has(line.productId)||seen.has(line.productId)||typeof line.goodQty!=='number'||!Number.isFinite(line.goodQty)||line.goodQty<0||typeof line.damagedQty!=='number'||!Number.isFinite(line.damagedQty)||line.damagedQty<0)return false;
  seen.add(line.productId);
 }
 return true;
}
function validOrderHistory(o:PurchaseOrder){
 if(o.receivingLog!==undefined&&!validReceiptLog(o.receivingLog,o.items))return false;
 if(o.receipts!==undefined&&(!Array.isArray(o.receipts)||o.receipts.length>100000||!o.receipts.every(r=>validReceiptLog(r,o.items))))return false;
 if(o.corrections!==undefined){
  if(!Array.isArray(o.corrections)||o.corrections.length>100000)return false;
  const ids=new Set(o.items.map(i=>i.productId));
  for(const c of o.corrections){
   if(!record(c)||!text(c.productId)||!ids.has(c.productId)||!stamp(c.at)||typeof c.reason!=='string'||!c.reason.trim()||c.reason.length>1000||typeof c.previous!=='number'||!Number.isFinite(c.previous)||c.previous<0||typeof c.qty!=='number'||!Number.isFinite(c.qty)||c.qty<0||c.qty>c.previous||(c.checkedBy!==undefined&&(!text(c.checkedBy)||c.checkedBy.length>120)))return false;
  }
 }
 return true;
}
function validRetail(p:Record<string,unknown>){
 if(p.retail===undefined)return true;
 const r=p.retail;
 if(!record(r)||!text(r.code)||p.id!=='retail:'+r.code||!text(r.supplierName)||!nonnegative(r.shop)||!nonnegative(r.warehouse)||r.shop+r.warehouse!==p.stock||typeof r.sourcePrice!=='number'||!Number.isFinite(r.sourcePrice)||r.sourcePrice<=0||!text(r.syncedAt)||!Number.isFinite(Date.parse(r.syncedAt))||typeof r.active!=='boolean'||!Array.isArray(r.movements))return false;
 if(r.deletedAt!==undefined&&(!text(r.deletedAt)||!Number.isFinite(Date.parse(r.deletedAt))||r.active!==false))return false;
 if(r.localEdit!==undefined){if(!record(r.localEdit)||Object.keys(r.localEdit).some(k=>!['name','barcode','category','minStock','maxStock','buyPrice','defaultSupplierId','purchaseUnits','supplierName'].includes(k)))return false;for(const [k,v] of Object.entries(r.localEdit)){if(k==='supplierName'){if(v!==r.supplierName)return false;}else if(JSON.stringify(v)!==JSON.stringify(p[k]))return false;}}
 const ids=new Set<string>();
 for(const m of r.movements){
  if(!record(m)||!text(m.id)||ids.has(m.id)||!text(m.poId)||!text(m.reference)||typeof m.qty!=='number'||!Number.isSafeInteger(m.qty)||!m.qty||!text(m.at)||!Number.isFinite(Date.parse(m.at)))return false;
  if(m.matchedAt!==undefined&&(!text(m.matchedAt)||!Number.isFinite(Date.parse(m.matchedAt))||Date.parse(m.matchedAt)<Date.parse(m.at)||!text(m.proof)))return false;
  ids.add(m.id);
 }
 return true;
}
function validSupplierOperations(orders:PurchaseOrder[]):boolean{
 const invoiceNumbers=new Set<string>(),invoiceIds=new Set<string>(),adjustmentRefs=new Set<string>(),realizationIds=new Set<string>();
 try{
  for(const o of orders){
   if(o.invoices!==undefined&&!Array.isArray(o.invoices)||o.replacementReturns!==undefined&&!Array.isArray(o.replacementReturns))return false;
   const prior:PurchaseOrder={...o,invoices:[]};
   for(const i of o.invoices??[]){
    if(!record(i)||!text(i.id)||invoiceIds.has(i.id)||!text(i.number)||!Array.isArray(i.lines)||!Array.isArray(i.payments))return false;
    const key=o.supplierId+':'+i.number.trim().toLowerCase();if(invoiceNumbers.has(key))return false;
    const final=o.realizations?.at(-1);
    const rebuilt=final?.status==='approved'?realizationInvoice(o,final):createInvoice([prior],prior,i,i.id);
    if(!rebuilt)return false;
    if(rebuilt.expectedAmount!==i.expectedAmount||rebuilt.dueDate!==i.dueDate)return false;
    if(i.varianceReason!==undefined&&!text(i.varianceReason))return false;
    for(const p of i.payments)if(!record(p)||!text(p.reference))return false;
    const next=replayInvoiceLedger(rebuilt,i);
    if(!isDeepStrictEqual(JSON.parse(JSON.stringify(next)),JSON.parse(JSON.stringify(i))))return false;
    for(const a of i.adjustments??[]){const key=JSON.stringify([o.supplierId,a.kind,a.reference.trim().toLowerCase()]);if(adjustmentRefs.has(key))return false;adjustmentRefs.add(key);}
    prior.invoices!.push(i);invoiceIds.add(i.id);invoiceNumbers.add(key);
   }
   for(const realization of o.realizations??[]){
    if(!record(realization)||!text(realization.id)||realizationIds.has(realization.id))return false;
    realizationIds.add(realization.id);
    if(realization.status==='returned'||realization.status==='approved'&&o.invoices?.some(i=>i.id===realization.id))continue;
    const number=realization.invoiceNumber.trim().toLowerCase();
    if(!number)continue;
    const key=o.supplierId+':'+number;
    if(invoiceNumbers.has(key))return false;
    invoiceNumbers.add(key);
   }
   const ids=new Set<string>(),refs=new Set<string>(),replacementRefs=new Set<string>(),closureRefs=new Set<string>(),outstanding=new Map<string,number>(),replaced=new Map<string,number>();
   for(const r of o.replacementReturns??[]){
    if(!record(r)||!text(r.id)||ids.has(r.id)||!text(r.productId)||!o.items.some(i=>i.productId===r.productId)||typeof r.qty!=='number'||!Number.isFinite(r.qty)||r.qty<=0||!text(r.reason)||!text(r.reference)||refs.has(r.reference.trim().toLowerCase())||!['requested','sent','replaced'].includes(r.status)||!text(r.createdAt)||!Number.isFinite(Date.parse(r.createdAt))||o.status==='draft'||o.status==='cancelled')return false;
    if(r.status!=='requested'&&(!text(r.sentAt)||!Number.isFinite(Date.parse(r.sentAt))||Date.parse(r.sentAt)<Date.parse(r.createdAt)))return false;
    if(r.closure!==undefined&&(!record(r.closure)||r.status!=='sent'||!text(r.closure.reference)||!text(r.closure.reason)||!text(r.closure.at)||!Number.isFinite(Date.parse(r.closure.at))||Date.parse(r.closure.at)<Date.parse(r.sentAt!)))return false;
    if(r.closure){const ref=r.closure.reference.trim().toLowerCase();if(!ref||closureRefs.has(ref))return false;closureRefs.add(ref);}
    if(r.status==='replaced'){
      if(!text(r.replacementReference)||replacementRefs.has(r.replacementReference.trim().toLowerCase())||!text(r.replacedAt)||!Number.isFinite(Date.parse(r.replacedAt))||Date.parse(r.replacedAt)<Date.parse(r.sentAt!))return false;
      replacementRefs.add(r.replacementReference.trim().toLowerCase());
    }
    const item=o.items.find(i=>i.productId===r.productId)!;const map=r.status==='replaced'?replaced:outstanding;map.set(r.productId,(map.get(r.productId)??0)+orderBaseQuantity(item,r.qty));ids.add(r.id);refs.add(r.reference.trim().toLowerCase());
   }
   for(const i of o.items)if((outstanding.get(i.productId)??0)>orderBaseQuantity(i,i.damagedQty??0)||(replaced.get(i.productId)??0)>orderBaseQuantity(i,i.receivedGoodQty??0))return false;
  }
  return true;
 }catch{return false;}
}

function validOrderRevisionHistory(o:PurchaseOrder):boolean{
 if(o.orderRevisions===undefined)return true;
 if(!Array.isArray(o.orderRevisions)||o.status==='draft'||o.orderRevisions.length>1000)return false;
 function validSnapshot(s:unknown):s is OrderRevisionSnapshot{
  if(!record(s)||!Array.isArray(s.items)||!s.items.length||!nonnegative(s.discount)||!nonnegative(s.taxAmount)||!nonnegative(s.total))return false;
  const ids=new Set<string>();let subtotal=0;
  for(const i of s.items){
   if(!record(i)||!text(i.productId)||ids.has(i.productId)||!text(i.name)||!text(i.unit)||!text(i.baseUnit)||!nonnegative(i.orderedQty)||!i.orderedQty||!nonnegative(i.baseQty)||i.baseQty<i.orderedQty||i.baseQty%i.orderedQty!==0||!nonnegative(i.unitPrice))return false;
   ids.add(i.productId);subtotal+=i.orderedQty*i.unitPrice;
  }
  return nonnegative(subtotal)&&s.discount<=subtotal&&subtotal-s.discount+s.taxAmount===s.total;
 }
 try{
  let previous:OrderRevisionSnapshot|undefined;
  for(const r of o.orderRevisions){
   if(!record(r)||!text(r.at)||!Number.isFinite(Date.parse(r.at))||!text(r.reason)||!r.reason.trim()||!validSnapshot(r.before)||!validSnapshot(r.after))return false;
   if(previous&&JSON.stringify(previous)!==JSON.stringify(r.before))return false;
   const before=new Map(r.before.items.map(i=>[i.productId,i]));
   if(r.after.items.some(i=>{const old=before.get(i.productId);return !old||i.baseQty>old.baseQty||i.baseUnit!==old.baseUnit||i.name!==old.name;}))return false;
   previous=r.after;
  }
  return !previous||JSON.stringify(previous)===JSON.stringify(orderRevisionSnapshot(o));
 }catch{return false;}
}

export function validWorkspace(value:unknown):value is Workspace{
 if(!record(value)||!Array.isArray(value.products)||!Array.isArray(value.orders)||value.products.length>100000||value.orders.length>100000)return false;
 if(value.companyProfile!==undefined&&!validCompanyProfile(value.companyProfile))return false;
 if(value.stockParameters!==undefined&&!validStockParameters(value.stockParameters))return false;
 if(value.supplierTerms!==undefined){if(!Array.isArray(value.supplierTerms)||value.supplierTerms.length>100000)return false;const ids=new Set<string>();for(const t of value.supplierTerms){if(!record(t)||!text(t.supplierId)||ids.has(t.supplierId)||!validTermDays(t.days))return false;ids.add(t.supplierId);}}
 const productIds=new Set<string>(),barcodes=new Set<string>(),poIds=new Set<string>(),poNumbers=new Set<string>();
 for(const p of value.products){
  if(!record(p)||!text(p.id)||productIds.has(p.id)||!text(p.barcode)||barcodes.has(p.barcode.toLowerCase())||!text(p.name)||!text(p.sku)||!text(p.unit)||!text(p.category)||!text(p.defaultSupplierId)||!nonnegative(p.stock)||!nonnegative(p.minStock)||!nonnegative(p.maxStock)||p.maxStock<p.minStock||!nonnegative(p.buyPrice))return false;
  if(!validRetail(p))return false;
  productIds.add(p.id);barcodes.add(p.barcode.toLowerCase());
  if(p.purchaseUnits!==undefined){if(!Array.isArray(p.purchaseUnits)||p.purchaseUnits.length>3)return false;const names=new Set([p.unit.toLowerCase()]);for(const u of p.purchaseUnits){if(!record(u)||!text(u.unit)||names.has(u.unit.toLowerCase())||!nonnegative(u.factor)||u.factor<2||!Number.isSafeInteger(u.factor*p.buyPrice))return false;names.add(u.unit.toLowerCase());if(u.barcode!==undefined){if(!text(u.barcode)||barcodes.has(u.barcode.toLowerCase()))return false;barcodes.add(u.barcode.toLowerCase());}}}
 }
 for(const o of value.orders){
  if(!record(o)||!text(o.id)||poIds.has(o.id)||!text(o.poNumber)||poNumbers.has(o.poNumber)||!text(o.supplierId)||!text(o.supplierName)||!text(o.createdAt)||!text(o.expectedDate)||typeof o.notes!=='string'||typeof o.includeTax!=='boolean'||!['draft','sent','partial','completed','discrepancy','cancelled'].includes(String(o.status))||!Array.isArray(o.items)||!o.items.length)return false;
  if(o.paymentTermDays!==undefined&&!validTermDays(o.paymentTermDays))return false;
  if(o.documentHeader!==undefined&&!validDocumentHeader(o.documentHeader))return false;
  const ids=new Set<string>();let subtotal=0;
  for(const i of o.items){
   if(!record(i)||!text(i.productId)||ids.has(i.productId)||!text(i.name)||!text(i.sku)||!text(i.barcode)||!text(i.unit)||!nonnegative(i.unitPrice)||!nonnegative(i.orderedQty)||!i.orderedQty)return false;
   if(i.unitFactor!==undefined&&(!nonnegative(i.unitFactor)||i.unitFactor<1||!text(i.baseUnit)||!Number.isSafeInteger(i.orderedQty*i.unitFactor)))return false;
   if(i.receivingUnits!==undefined){
    if(!Array.isArray(i.receivingUnits)||i.receivingUnits.length>4)return false;
    const names=new Set<string>();
    for(const u of i.receivingUnits){if(!record(u)||!text(u.unit)||names.has(u.unit.toLowerCase())||!nonnegative(u.factor)||u.factor<1||(u.barcode!==undefined&&!text(u.barcode)))return false;names.add(u.unit.toLowerCase());}
    if(!i.receivingUnits.some(u=>u.unit===(i.baseUnit??i.unit)&&u.factor===1)||!i.receivingUnits.some(u=>u.unit===i.unit&&u.factor===(i.unitFactor??1)))return false;
   }
   if([i.receivedGoodQty,i.damagedQty].some(v=>v!==undefined&&(typeof v!=='number'||!Number.isFinite(v)||v<0)))return false;
   try{const item=i as unknown as POItem;if(orderBaseQuantity(item,Number(i.receivedGoodQty??0))+orderBaseQuantity(item,Number(i.damagedQty??0))>orderBaseQuantity(item))return false;}catch{return false;}
   ids.add(i.productId);subtotal+=i.unitPrice*i.orderedQty;
  }
  const discount=o.discount??0,tax=o.taxAmount??(o.includeTax?Math.round(subtotal*.11):0);
  if(!nonnegative(subtotal)||!nonnegative(discount)||discount>subtotal||!nonnegative(tax)||!nonnegative(subtotal-discount+tax))return false;
  poIds.add(o.id);poNumbers.add(o.poNumber);
 }
 return (value.orders as PurchaseOrder[]).every(o=>validOrderHistory(o)&&validOrderRevisionHistory(o)&&validRealizationHistory(o))&&validSupplierOperations(value.orders as PurchaseOrder[]);
}

export function createWorkspaceStore(file:string,shared?:DatabaseSync){
 mkdirSync(dirname(file),{recursive:true});
 const ownsConnection=!shared;
 const db=shared??new DatabaseSync(file);
 try{
 db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS workspace_audit (revision INTEGER PRIMARY KEY, updated_at TEXT NOT NULL, products INTEGER NOT NULL, orders INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS transaction_audit (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, at TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, before_json TEXT, after_json TEXT); CREATE INDEX IF NOT EXISTS transaction_audit_entity ON transaction_audit(entity_type,entity_id,revision)');
 migrateWorkspace(db,validWorkspace);
 }catch(e){if(ownsConnection)db.close();throw e;}
 const read=()=>{
  if(db.isTransaction)return readStoredWorkspace(db);
  db.exec('BEGIN');
  try{const result=readStoredWorkspace(db);db.exec('COMMIT');return result;}
  catch(e){db.exec('ROLLBACK');throw e;}
 };
 const save=(expected:number,state:unknown)=>{
  if(!nonnegative(expected)||!validWorkspace(state))throw new Error('Data workspace tidak valid.');
  db.exec('BEGIN IMMEDIATE');
  try{
   const current=read();
   if(current.revision!==expected)throw new Error('Konflik versi database. Muat ulang data.');
   const revision=expected+1,at=new Date().toISOString();
   writeRelational(db,revision,state,at,current.state);
   db.prepare('INSERT INTO workspace_audit(revision,updated_at,products,orders) VALUES(?,?,?,?)').run(revision,at,state.products.length,state.orders.length);
   const event=db.prepare('INSERT INTO transaction_audit(revision,at,entity_type,entity_id,action,before_json,after_json) VALUES(?,?,?,?,?,?,?)');
   const recordChanges=<T extends object>(type:string,before:T[],after:T[],key:(row:T)=>string)=>{
    const old=new Map(before.map(row=>[key(row),row])),next=new Map(after.map(row=>[key(row),row]));
    for(const id of new Set([...old.keys(),...next.keys()])){
     const a=old.get(id),b=next.get(id);
     if(isDeepStrictEqual(a===undefined?undefined:JSON.parse(JSON.stringify(a)),b===undefined?undefined:JSON.parse(JSON.stringify(b))))continue;
     event.run(revision,at,type,id,!a?'created':!b?'removed':'updated',a?JSON.stringify(a):null,b?JSON.stringify(b):null);
    }
   };
   recordChanges('purchase_order',current.state?.orders??[],state.orders,row=>row.id);
   recordChanges('supplier_term',current.state?.supplierTerms??[],state.supplierTerms??[],row=>row.supplierId);
   recordChanges('company_profile',current.state?.companyProfile?[current.state.companyProfile]:[],state.companyProfile?[state.companyProfile]:[],()=> 'company');
   recordChanges('stock_parameter',current.state?.stockParameters??[],state.stockParameters??[],row=>row.supplierCode);
   db.exec('COMMIT');return {revision,state};
  }catch(error){db.exec('ROLLBACK');throw error;}
 };
 const backup=(target:string)=>{
  if(existsSync(target))throw new Error('Nama backup sudah ada.');
  mkdirSync(dirname(target),{recursive:true});
  const temp=mkdtempSync(join(dirname(target),'.backup-tmp-'));
  const staging=join(temp,'snapshot.sqlite');
  try{
   db.prepare('VACUUM INTO ?').run(staging);
   const check=new DatabaseSync(staging,{readOnly:true});
   try{
    if(Object.values(check.prepare('PRAGMA integrity_check').get()??{})[0]!=='ok'||check.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Backup tidak valid.');
    const snapshot=readStoredWorkspace(check);
    if(!snapshot.state||!validWorkspace(snapshot.state))throw new Error('Isi backup tidak valid.');
   }finally{check.close();}
   // Publish only after validation; hard link refuses an existing destination.
   linkSync(staging,target);
  }finally{rmSync(temp,{recursive:true,force:true});}
 };
 const restore=(expected:number,source:string,safety:string,transform:(state:Workspace)=>Workspace=(state)=>state)=>{
  if(read().revision!==expected)throw new Error('Konflik versi database. Muat ulang data.');
  const backupDb=new DatabaseSync(source,{readOnly:true});
  let state:unknown;
  try{
   if(Object.values(backupDb.prepare('PRAGMA integrity_check').get()??{})[0]!=='ok')throw new Error('Backup tidak valid.');
   const row=readStoredWorkspace(backupDb);
   if(!row.state)throw new Error('Backup tidak memiliki data.');
   if(backupDb.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Relasi backup tidak valid.');
   state=row.state;
   if(!validWorkspace(state))throw new Error('Skema atau isi backup tidak valid.');
  }finally{backupDb.close();}
  backup(safety);
  return save(expected,transform(state as Workspace));
 };
	return {read,save,backup,restore,sqlite:db,close:()=>{if(ownsConnection)db.close();}};
}
