import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkspaceStore} from '../server/workspace.ts';
import {submitRealization,submitWarehouseRealization,reviewRealization,confirmRealization} from '../server/realization-api.ts';
import {evaluateSuppliers,realizationComparison} from '../src/utils/supplierEvaluation.ts';
import {financeSummary} from '../src/utils/financeLedger.ts';
import {validateWorkspaceTransition} from '../server/workspace-transition.ts';
import {realizationLineAmount,validateRealizationLines} from '../src/utils/realizationReceipt.ts';
import type {PurchaseOrder,Product} from '../src/types/inventory.ts';

test('package price stays exact through submission, SQLite reopen, approval and backup',()=>{
 const dir=mkdtempSync(join(tmpdir(),'realization-price-')),file=join(dir,'test.sqlite');
 let db=createWorkspaceStore(file);
 const order:PurchaseOrder={id:'p',poNumber:'PO-PRICE',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:30,items:[{productId:'a',name:'Kemasan',sku:'A',barcode:'BOX-A',unit:'BOX',baseUnit:'PCS',unitFactor:12,orderedQty:1,unitPrice:100}]};
 const line={productId:'a',goodBase:12,damagedBase:0,basePrice:100,priceFactor:12,reason:''};
 try{
  assert.equal(validateRealizationLines(order,[],[line]).subtotal,100);
  assert.equal(realizationLineAmount(11,100,12),92);
  assert.throws(()=>validateRealizationLines(order,[],[{...line,priceFactor:0}]),/Satuan harga/);
  assert.throws(()=>validateRealizationLines(order,[],[{...line,priceFactor:6}]),/Satuan harga/);
  assert.throws(()=>validateRealizationLines(order,[],[{...line,basePrice:99}]),/Alasan/);
  db.save(0,{products:[],orders:[order]});
  submitRealization(db,{revision:1,poId:'p',checkedBy:'Gudang',deliveryNoteNo:'SJ',invoiceNumber:'F-PRICE',invoiceDate:'2026-12-02',discount:0,tax:0,lines:[line]},[]);
  db.close();db=createWorkspaceStore(file);
  reviewRealization(db,{revision:2,poId:'p',decision:'approved',reviewedBy:'Admin',reason:''});
  const final=db.read().state!.orders[0];
  assert.equal(final.invoices![0].amount,100);
  assert.deepEqual(final.invoices![0].lines,[{productId:'a',qty:1}]);
  assert.equal(final.realizations![0].lines[0].priceFactor,12);
  assert.equal(realizationComparison(final.realizations![0])[0].priceChanged,false);
  db.backup(join(dir,'backup.sqlite'));
  const backup=createWorkspaceStore(join(dir,'backup.sqlite'));
  try{assert.deepEqual(backup.read().state,db.read().state);}finally{backup.close();}
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('warehouse check, admin addition, gudang confirmation and invoice history survive reopen',()=>{
 const dir=mkdtempSync(join(tmpdir(),'realization-'));
 const file=join(dir,'test.sqlite');
 const order:PurchaseOrder={id:'p',poNumber:'PO-1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:30,items:[{productId:'a',name:'Keju',sku:'a',barcode:'a',unit:'PCS',orderedQty:100,unitPrice:5000}]};
 const extra:Product={id:'b',name:'Stroberi',sku:'b',barcode:'b',unit:'PCS',buyPrice:5000,stock:0,minStock:0,maxStock:30,defaultSupplierId:'s',category:'Snack'};
 const check={revision:1,poId:'p',checkedBy:'Gudang',deliveryNoteNo:'SJ-1',summaryNote:'Kurang 20',lines:[{productId:'a',goodBase:80,damagedBase:0}]};
 const finalLines=[{productId:'a',goodBase:80,damagedBase:0,basePrice:5000,reason:'Kosong'},{productId:'b',goodBase:30,damagedBase:0,basePrice:5000,reason:'Penawaran'}];
 let db=createWorkspaceStore(file);
 try{
  db.save(0,{products:[],orders:[order],supplierTerms:[{supplierId:'s',days:30}]});
  assert.throws(()=>submitRealization(db,{...check,lines:[...check.lines,{productId:'b',goodBase:30,damagedBase:0}]},[extra]),/barang yang ada di PO/);
  submitRealization(db,check,[]);
  assert.throws(()=>submitRealization(db,check,[]),/Konflik/);
  db.close();db=createWorkspaceStore(file);
  const state=db.read().state!;
  const saved=state.orders[0];
  const tampered=structuredClone(state);
  tampered.orders[0].realizations![0].total=1;
  assert.throws(()=>db.save(2,tampered),/invalid|tidak valid/i);
  const duplicated=structuredClone(state);
  duplicated.orders.push({...structuredClone(saved),id:'other',poNumber:'PO-2'});
  assert.throws(()=>db.save(2,duplicated),/tidak valid/i);
  assert.deepEqual(saved.items,order.items);
  assert.equal(saved.realizations![0].total,400000);
  assert.equal(saved.realizations![0].original.total,500000);
  assert.equal(saved.realizations![0].warehouseNote,'Kurang 20');
  assert.equal(saved.realizations![0].invoiceNumber,'');
  assert.throws(()=>validateWorkspaceTransition(state,{...state,orders:[order]}));
  assert.throws(()=>reviewRealization(db,{revision:1,poId:'p',decision:'approved',reviewedBy:'Admin',reason:''}),/Konflik/);
  reviewRealization(db,{revision:2,poId:'p',decision:'returned',reviewedBy:'Admin',reason:'Periksa kembali'});
  submitRealization(db,{...check,revision:3,summaryNote:'Cek ulang'},[]);
  assert.throws(()=>reviewRealization(db,{revision:4,poId:'p',decision:'adjusted',reviewedBy:'Admin',reason:'',invoiceNumber:'',invoiceDate:'',lines:finalLines},[extra]),/faktur/i);
  const adjusted=reviewRealization(db,{revision:4,poId:'p',decision:'adjusted',reviewedBy:'Admin',reason:'Tambahan sales',invoiceNumber:'F-1',invoiceDate:'2026-12-02',discount:0,tax:0,lines:finalLines},[extra]);
  assert.equal(adjusted.realization.status,'waiting_warehouse');
  assert.equal(adjusted.realization.total,550000);
  const rejected=confirmRealization(db,{revision:5,poId:'p',decision:'rejected',reason:'Belum datang'});
  assert.equal(rejected.realization.status,'pending');
  assert.equal(rejected.realization.warehouseNote,'Belum datang');
  assert.equal(rejected.realization.reviewedBy,undefined);
  reviewRealization(db,{revision:6,poId:'p',decision:'adjusted',reviewedBy:'Admin',reason:'Konfirmasi ulang',invoiceNumber:'F-1',invoiceDate:'2026-12-02',discount:0,tax:0,lines:finalLines},[extra]);
  const confirmed=confirmRealization(db,{revision:7,poId:'p',decision:'approved',confirmedBy:'Gudang'});
  assert.equal(confirmed.realization.status,'approved');
  assert.equal(confirmed.realization.confirmedBy,'Gudang');
  const final=db.read().state!.orders[0];
  assert.equal(final.realizations!.length,2);
  assert.equal(final.realizations![0].status,'returned');
  assert.equal(final.realizations![1].status,'approved');
  assert.equal(final.status,'completed');
  assert.equal(final.invoices?.length,1);
  assert.equal(final.invoices![0].amount,550000);
  assert.equal(final.invoices![0].dueDate,'2027-01-01');
  assert.deepEqual(final.invoices![0].lines,[{productId:'a',qty:80},{productId:'b',qty:30}]);
  const paid={...final,invoices:[{...final.invoices![0],payments:[{date:'2026-12-03',amount:100000,reference:'PAY-1'}]}]};
  const before=db.read().state!;
  validateWorkspaceTransition(before,{...before,orders:[paid]});
  assert.throws(()=>validateWorkspaceTransition(before,{...before,orders:[{...paid,notes:'tampered'}]}));
  db.save(8,{...before,orders:[paid]});
  assert.equal(db.read().state!.orders[0].invoices![0].payments[0].amount,100000);
  assert.equal(financeSummary(db.read().state!.orders,'2027-01-02').payable,450000);
  assert.equal(financeSummary(db.read().state!.orders,'2027-01-02').overdue,450000);
  const rows=realizationComparison(final.realizations![1]);
  assert.equal(rows[0].shortage,20);
  assert.equal(rows[1].additional,30);
  assert.deepEqual(evaluateSuppliers([final]),[{supplierId:'s',supplierName:'Supplier',count:1,shortage:1,additional:1,priceChanged:0,damaged:0,originalTotal:500000,finalTotal:550000}]);
  assert.deepEqual(evaluateSuppliers([saved]),[]);
  assert.throws(()=>reviewRealization(db,{revision:9,poId:'p',decision:'approved',reviewedBy:'Admin',reason:''}));
  assert.throws(()=>confirmRealization(db,{revision:9,poId:'p',decision:'approved'}));
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('warehouse submission ignores admin finance fields and zero-total realization needs no invoice',()=>{
 const dir=mkdtempSync(join(tmpdir(),'realization-warehouse-')),file=join(dir,'test.sqlite');
 const order:PurchaseOrder={id:'p',poNumber:'PO-1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:30,items:[{productId:'a',name:'Keju',sku:'a',barcode:'a',unit:'PCS',orderedQty:5,unitPrice:1000}]};
 const db=createWorkspaceStore(file);
 try{
  db.save(0,{products:[],orders:[order],supplierTerms:[{supplierId:'s',days:30}]});
  const submitted=submitWarehouseRealization(db,{revision:1,poId:'p',checkedBy:'Gudang',deliveryNoteNo:'SJ',invoiceNumber:'F-FAKE',invoiceDate:'2026-12-02',discount:4000,tax:7,lines:[{productId:'a',goodBase:5,damagedBase:0,basePrice:0,reason:'x'}]},[]);
  assert.equal(submitted.realization.subtotal,5000);
  assert.equal(submitted.realization.total,5000);
  assert.equal(submitted.realization.discount,0);
  assert.equal(submitted.realization.tax,0);
  assert.equal(submitted.realization.invoiceNumber,'');
  assert.equal(submitted.realization.invoiceDate,'');
  reviewRealization(db,{revision:2,poId:'p',decision:'returned',reviewedBy:'Admin',reason:'Kembalikan'},[]);
  submitWarehouseRealization(db,{revision:3,poId:'p',checkedBy:'Gudang',deliveryNoteNo:'SJ-2',lines:[{productId:'a',goodBase:0,damagedBase:5}]},[]);
  reviewRealization(db,{revision:4,poId:'p',decision:'approved',reviewedBy:'Admin',reason:'',invoiceNumber:'',invoiceDate:''},[]);
  const final=db.read().state!.orders[0];
  assert.equal(final.status,'completed');
  assert.equal(final.invoices?.length,0);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('admin quantity increase requires gudang confirmation before approval',()=>{
 const dir=mkdtempSync(join(tmpdir(),'realization-increase-')),file=join(dir,'test.sqlite');
 const order:PurchaseOrder={id:'p',poNumber:'PO-1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:0,items:[{productId:'a',name:'Keju',sku:'a',barcode:'a',unit:'PCS',orderedQty:50,unitPrice:1000}]};
 const db=createWorkspaceStore(file);
 try{
  db.save(0,{products:[],orders:[order],supplierTerms:[{supplierId:'s',days:0}]});
  submitRealization(db,{revision:1,poId:'p',checkedBy:'Gudang',deliveryNoteNo:'SJ',lines:[{productId:'a',goodBase:50,damagedBase:0}]},[]);
  const line={productId:'a',goodBase:100,damagedBase:0,basePrice:1000,reason:'Kenaikan penjualan'};
  assert.throws(()=>reviewRealization(db,{revision:2,poId:'p',decision:'approved',reviewedBy:'Admin',reason:'',invoiceNumber:'F-1',invoiceDate:'2026-12-02',discount:0,tax:0,lines:[line]}),/Gudang/);
  const adjusted=reviewRealization(db,{revision:2,poId:'p',decision:'adjusted',reviewedBy:'Admin',reason:'Kenaikan penjualan',invoiceNumber:'F-1',invoiceDate:'2026-12-02',discount:0,tax:0,lines:[line]});
  assert.equal(adjusted.realization.status,'waiting_warehouse');
  assert.equal(adjusted.realization.total,100000);
  assert.throws(()=>reviewRealization(db,{revision:3,poId:'p',decision:'approved',reviewedBy:'Admin',reason:''}));
  confirmRealization(db,{revision:3,poId:'p',decision:'approved'});
  const final=db.read().state!.orders[0];
  assert.equal(final.status,'completed');
  assert.equal(final.invoices![0].amount,100000);
  assert.equal(final.invoices![0].dueDate,'2026-12-02');
  assert.deepEqual(evaluateSuppliers([final]),[{supplierId:'s',supplierName:'Supplier',count:1,shortage:0,additional:1,priceChanged:0,damaged:0,originalTotal:50000,finalTotal:100000}]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
