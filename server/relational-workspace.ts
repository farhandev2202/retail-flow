import type {DatabaseSync,SQLInputValue} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import type {Workspace} from './workspace.ts';

type Obj=Record<string,unknown>;
type Field=[string,string];
type Spec={table:string;fields:Field[];children?:Child[]};
type Child={key:string;spec:Spec;single?:boolean};
const str='TEXT NOT NULL',opt='TEXT',int='INTEGER NOT NULL CHECK(@>=0)',oi='INTEGER CHECK(@>=0)',qty='REAL CHECK(@>=0)';
const field=(name:string,type:string):Field=>[name,type];
const make=(table:string,fields:Field[],children?:Child[]):Spec=>({table,fields,children});
const units=make('po_item_units',[field('unit',str),field('factor','INTEGER NOT NULL CHECK(@>0)'),field('barcode',opt)]);
const items=make('purchase_order_items',[field('productId',str),field('sku',str),field('barcode',str),field('name',str),field('unit',str),field('baseUnit',opt),field('unitFactor','INTEGER CHECK(@>0)'),field('unitPrice',int),field('orderedQty','INTEGER NOT NULL CHECK(@>0)'),field('receivedGoodQty',qty),field('damagedQty',qty),field('qcNote',opt)],[{key:'receivingUnits',spec:units}]);
const receiptItems=make('receipt_items',[field('productId',str),field('goodQty','REAL NOT NULL CHECK(@>=0)'),field('damagedQty','REAL NOT NULL CHECK(@>=0)')]);
const receipts=make('goods_receipts',[field('checkedAt',str),field('checkedBy',str),field('deliveryNoteNo',str),field('summaryNote',str),field('hasDiscrepancy','INTEGER NOT NULL CHECK(@ IN (0,1))')],[{key:'items',spec:receiptItems}]);
const adjustments=make('invoice_adjustments',[field('kind',"TEXT NOT NULL CHECK(@ IN ('credit','refund','reverse_payment'))"),field('date',str),field('amount','INTEGER NOT NULL CHECK(@>0)'),field('reference',str),field('reason',str),field('paymentCount',int),field('targetReference',opt)]);
const closure=make('return_closures',[field('reference',str),field('reason',str),field('at',str)]);
const invoices=make('supplier_invoices',[field('id',str),field('number',str),field('date',str),field('dueDate',str),field('termDays','INTEGER NOT NULL CHECK(@ BETWEEN 0 AND 365)'),field('amount','INTEGER NOT NULL CHECK(@>0)'),field('expectedAmount',int),field('varianceReason',opt)],[{key:'lines',spec:make('invoice_items',[field('productId',str),field('qty','REAL NOT NULL CHECK(@>0)')])},{key:'payments',spec:make('supplier_payments',[field('date',str),field('amount','INTEGER NOT NULL CHECK(@>0)'),field('reference',str)])},{key:'adjustments',spec:adjustments}]);
const po=make('purchase_orders',[field('id',str),field('poNumber',str),field('supplierId',str),field('supplierName',str),field('paymentTermDays','INTEGER CHECK(@ BETWEEN 0 AND 365)'),field('status',"TEXT NOT NULL CHECK(@ IN ('draft','sent','partial','completed','discrepancy','cancelled'))"),field('createdAt',str),field('expectedDate',str),field('includeTax','INTEGER NOT NULL CHECK(@ IN (0,1))'),field('discount',oi),field('taxAmount',oi),field('notes',str),field('cancelledAt',opt),field('cancelReason',opt)],[{key:'items',spec:items},{key:'receipts',spec:receipts},{key:'receivingLog',spec:receipts,single:true},{key:'orderRevisions',spec:make('po_revisions',[field('at',str),field('reason',str)])},{key:'invoices',spec:invoices},{key:'replacementReturns',spec:make('supplier_returns',[field('id',str),field('productId',str),field('qty','REAL NOT NULL CHECK(@>0)'),field('reason',str),field('reference',str),field('status',"TEXT NOT NULL CHECK(@ IN ('requested','sent','replaced'))"),field('createdAt',str),field('sentAt',opt),field('replacementReference',opt),field('replacedAt',opt)],[{key:'closure',spec:closure,single:true}])},{key:'corrections',spec:make('receipt_corrections',[field('productId',str),field('previous','REAL NOT NULL CHECK(@>=0)'),field('qty','REAL NOT NULL CHECK(@>=0)'),field('reason',str),field('at',str)])}]);
const snake=(s:string)=>s.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
const col=(s:string)=>'"'+snake(s)+'"';
const booleans=new Set(['includeTax','hasDiscrepancy']);
const json=(v:unknown)=>JSON.stringify(v);
const clean=(v:unknown)=>JSON.parse(json(v));
const equal=(a:unknown,b:unknown)=>isDeepStrictEqual(a,b);
const exists=(db:DatabaseSync,table:string)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
const version=3;
function createFinanceTables(db:DatabaseSync){
 db.exec(`CREATE TABLE invoice_adjustments(row_id INTEGER PRIMARY KEY,parent_id INTEGER NOT NULL REFERENCES supplier_invoices(row_id) ON DELETE CASCADE,slot TEXT NOT NULL,position INTEGER NOT NULL CHECK(position>=0),kind TEXT NOT NULL CHECK(kind IN ('credit','refund','reverse_payment')),date TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),reference TEXT NOT NULL,reason TEXT NOT NULL,payment_count INTEGER NOT NULL CHECK(payment_count>=0),target_reference TEXT,extra_json TEXT NOT NULL CHECK(json_valid(extra_json)),UNIQUE(parent_id,slot,position)) STRICT;
 CREATE INDEX idx_invoice_adjustments_parent ON invoice_adjustments(parent_id);
 CREATE TABLE return_closures(row_id INTEGER PRIMARY KEY,parent_id INTEGER NOT NULL REFERENCES supplier_returns(row_id) ON DELETE CASCADE,slot TEXT NOT NULL,position INTEGER NOT NULL CHECK(position>=0),reference TEXT NOT NULL,reason TEXT NOT NULL,at TEXT NOT NULL,extra_json TEXT NOT NULL CHECK(json_valid(extra_json)),UNIQUE(parent_id,slot,position)) STRICT;
 CREATE INDEX idx_return_closures_parent ON return_closures(parent_id);
 CREATE UNIQUE INDEX adjustment_reference_per_invoice ON invoice_adjustments(parent_id,reference COLLATE NOCASE);
 CREATE UNIQUE INDEX return_closure_per_return ON return_closures(parent_id);`);
}
function createTables(db:DatabaseSync){
 db.exec(`CREATE TABLE workspace_meta(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL CHECK(revision>=0),updated_at TEXT NOT NULL,has_terms INTEGER NOT NULL CHECK(has_terms IN(0,1)),extra_json TEXT NOT NULL CHECK(json_valid(extra_json))) STRICT;
 CREATE TABLE supplier_terms(supplier_id TEXT PRIMARY KEY,days INTEGER NOT NULL CHECK(days BETWEEN 0 AND 365),position INTEGER NOT NULL CHECK(position>=0),extra_json TEXT NOT NULL CHECK(json_valid(extra_json))) STRICT;
 CREATE TABLE legacy_products(position INTEGER PRIMARY KEY,extra_json TEXT NOT NULL CHECK(json_valid(extra_json))) STRICT;`);
 const created=new Set<string>();
 function create(spec:Spec,parent?:Spec){
  if(created.has(spec.table))return;
  created.add(spec.table);
  const root=!parent;
  const columns=spec.fields.map(([k,t])=>col(k)+' '+t.replaceAll('@',col(k)));
  const parentField=parent?.table==='purchase_orders'?'po_id':'parent_id';
  const fk=parent?.table==='purchase_orders'?'id':'row_id';
  db.exec('CREATE TABLE '+spec.table+' ('+(root?'position INTEGER NOT NULL CHECK(position>=0),':'row_id INTEGER PRIMARY KEY,'+parentField+' '+(fk==='id'?'TEXT':'INTEGER')+' NOT NULL REFERENCES '+parent!.table+'('+fk+') ON DELETE CASCADE,slot TEXT NOT NULL,position INTEGER NOT NULL CHECK(position>=0),')+columns.join(',')+',extra_json TEXT NOT NULL CHECK(json_valid(extra_json))'+(root?',PRIMARY KEY(id),UNIQUE(po_number)':',UNIQUE('+parentField+',slot,position)')+') STRICT;');
  if(parent)db.exec('CREATE INDEX idx_'+spec.table+'_parent ON '+spec.table+'('+parentField+');');
  for(const c of spec.children??[])create(c.spec,spec);
 }
 create(po);
 db.exec(`CREATE UNIQUE INDEX po_product_unique ON purchase_order_items(po_id,product_id);
 CREATE UNIQUE INDEX invoice_id_unique ON supplier_invoices(id);
 CREATE UNIQUE INDEX return_id_per_po ON supplier_returns(po_id,id);
 CREATE INDEX po_supplier_status ON purchase_orders(supplier_id,status);
 CREATE INDEX invoice_due ON supplier_invoices(due_date);
 CREATE UNIQUE INDEX unit_per_item ON po_item_units(parent_id,unit COLLATE NOCASE);
 CREATE UNIQUE INDEX receipt_item_per_log ON receipt_items(parent_id,product_id);
 CREATE UNIQUE INDEX invoice_item_per_invoice ON invoice_items(parent_id,product_id);
 CREATE UNIQUE INDEX payment_reference_per_invoice ON supplier_payments(parent_id,reference COLLATE NOCASE);
 CREATE UNIQUE INDEX adjustment_reference_per_invoice ON invoice_adjustments(parent_id,reference COLLATE NOCASE);
 CREATE UNIQUE INDEX return_closure_per_return ON return_closures(parent_id);`);
}
function insert(db:DatabaseSync,spec:Spec,value:Obj,position:number,parent?:{spec:Spec;id:string|number;slot:string}){
 const extra={...value};
 const columns=['position'],values:SQLInputValue[]=[position];
 if(parent){columns.push(parent.spec.table==='purchase_orders'?'po_id':'parent_id','slot');values.push(parent.id,parent.slot);}
 for(const [key] of spec.fields){
  columns.push(col(key));const v=value[key];values.push(v==null?null:booleans.has(key)?Number(v):v as SQLInputValue);delete extra[key];
 }
 for(const child of spec.children??[])if(Object.hasOwn(extra,child.key)&&extra[child.key]!==undefined)extra[child.key]=child.single?true:[];
 columns.push('extra_json');values.push(json(extra));
 const result=db.prepare('INSERT INTO '+spec.table+'('+columns.join(',')+') VALUES('+values.map(()=>'?').join(',')+')').run(...values);
 const id=parent?Number(result.lastInsertRowid):String(value.id);
 for(const child of spec.children??[]){
  const children=value[child.key];
  if(children===undefined)continue;
  if(child.single){if(!children||typeof children!=='object'||Array.isArray(children))throw Error('Histori penerimaan tidak valid.');insert(db,child.spec,children as Obj,0,{spec,id,slot:child.key});}
  else{if(!Array.isArray(children))throw Error('Daftar transaksi tidak valid.');children.forEach((row,i)=>insert(db,child.spec,row,i,{spec,id,slot:child.key}));}
 }
}
function readRows(db:DatabaseSync,spec:Spec,parent?:{spec:Spec;id:string|number;slot:string}):Obj[]{
 if((spec.table==='invoice_adjustments'||spec.table==='return_closures')&&!exists(db,spec.table)&&Number(db.prepare('PRAGMA user_version').get()?.user_version)===2)return [];
 const rows=parent?db.prepare('SELECT * FROM '+spec.table+' WHERE '+(parent.spec.table==='purchase_orders'?'po_id':'parent_id')+'=? AND slot=? ORDER BY position').all(parent.id,parent.slot):db.prepare('SELECT * FROM '+spec.table+' ORDER BY position').all();
 return rows.map(row=>{
  const value:Obj=JSON.parse(String(row.extra_json));
  for(const [key] of spec.fields){const v=row[snake(key)];if(v!==null)value[key]=booleans.has(key)?!!v:v;}
  const id=parent?Number(row.row_id):String(row.id);
  for(const child of spec.children??[]){
   const children=readRows(db,child.spec,{spec,id,slot:child.key});
   if(Object.hasOwn(value,child.key)||children.length){
    if(child.single){if(children.length!==1)throw Error('Relasi histori penerimaan tidak valid.');value[child.key]=children[0];}
    else value[child.key]=children;
   }
  }
  return value;
 });
}
export function readStoredWorkspace(db:DatabaseSync):{revision:number;state:Workspace|null}{
 if(!exists(db,'workspace_meta')){
  if(!exists(db,'workspace'))return {revision:0,state:null};
  const row=db.prepare('SELECT revision,payload FROM workspace WHERE id=1').get();
  return row?{revision:Number(row.revision),state:JSON.parse(String(row.payload))}:{revision:0,state:null};
 }
 const row=db.prepare('SELECT * FROM workspace_meta WHERE id=1').get();
 if(!row)return {revision:0,state:null};
 const state=JSON.parse(String(row.extra_json)) as Workspace;
 state.products=db.prepare('SELECT extra_json FROM legacy_products ORDER BY position').all().map(r=>JSON.parse(String(r.extra_json)));
 state.orders=readRows(db,po) as unknown as Workspace['orders'];
 if(row.has_terms)state.supplierTerms=db.prepare('SELECT * FROM supplier_terms ORDER BY position').all().map(r=>({...JSON.parse(String(r.extra_json)),supplierId:r.supplier_id,days:r.days}));
 return {revision:Number(row.revision),state};
}
export function writeRelational(db:DatabaseSync,revision:number,state:Workspace,at:string,previous:Workspace|null){
 const normalized=clean(state) as Workspace;
 const extra={...normalized} as Obj;delete extra.products;delete extra.orders;delete extra.supplierTerms;
 db.prepare('INSERT INTO workspace_meta VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,updated_at=excluded.updated_at,has_terms=excluded.has_terms,extra_json=excluded.extra_json').run(revision,at,Number(normalized.supplierTerms!==undefined),json(extra));
 if(!equal(previous?.products??[],normalized.products)){
  db.exec('DELETE FROM legacy_products');
  const insertProduct=db.prepare('INSERT INTO legacy_products VALUES(?,?)');
  normalized.products.forEach((p,i)=>insertProduct.run(i,json(p)));
 }
 if(!equal(previous?.supplierTerms??[],normalized.supplierTerms??[])){
  db.exec('DELETE FROM supplier_terms');
  const put=db.prepare('INSERT INTO supplier_terms VALUES(?,?,?,?)');
  (normalized.supplierTerms??[]).forEach((t,i)=>{const rest={...t} as Obj;delete rest.supplierId;delete rest.days;put.run(t.supplierId,t.days,i,json(rest));});
 }
 const old=new Map((previous?.orders??[]).map(o=>[o.id,o]));
 const next=new Set(normalized.orders.map(o=>o.id));
 const del=db.prepare('DELETE FROM purchase_orders WHERE id=?');
 for(const id of old.keys())if(!next.has(id))del.run(id);
 normalized.orders.forEach((o,i)=>{
  if(equal(old.get(o.id),o))db.prepare('UPDATE purchase_orders SET position=? WHERE id=?').run(i,o.id);
  else{del.run(o.id);insert(db,po,o as unknown as Obj,i);}
 });
}
export function migrateWorkspace(db:DatabaseSync,validate:(value:unknown)=>value is Workspace){
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
 try{
  const currentVersion=Number(db.prepare('PRAGMA user_version').get()?.user_version??0);
  if(currentVersion===version){if(!exists(db,'workspace_meta')||exists(db,'workspace'))throw Error('Skema SQLite tidak konsisten.');db.exec('COMMIT');return;}
  if(currentVersion===2){
   const prior=readStoredWorkspace(db);
   if(prior.state&&!validate(prior.state))throw Error('Data SQLite lama tidak valid; migrasi dibatalkan.');
   createFinanceTables(db);
   const result=readStoredWorkspace(db);
   if(!equal(result,prior)||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Verifikasi migrasi keuangan gagal.');
   db.exec('PRAGMA user_version=3; COMMIT');return;
  }
  if(currentVersion!==0||exists(db,'workspace_meta'))throw Error('Versi skema SQLite tidak didukung.');
  const prior=readStoredWorkspace(db);
  if(prior.state&&!validate(prior.state))throw Error('Data SQLite lama tidak valid; migrasi dibatalkan.');
  const at=exists(db,'workspace')?db.prepare('SELECT updated_at FROM workspace WHERE id=1').get()?.updated_at:undefined;
  createTables(db);
  if(prior.state){
   writeRelational(db,prior.revision,prior.state,String(at??new Date().toISOString()),null);
   const result=readStoredWorkspace(db);
   if(result.revision!==prior.revision||!equal(result.state,prior.state)||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Verifikasi migrasi tidak identik.');
  }
  if(exists(db,'workspace'))db.exec('DROP TABLE workspace');
  db.exec('PRAGMA user_version=3; COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
