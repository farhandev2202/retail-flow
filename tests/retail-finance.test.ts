import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapRetailMaster} from '../src/utils/retailSync.ts';
import {createInvoice,expectedInvoiceAmount,recordPayment,createReturn,dispatchReturn,receiveReplacement} from '../src/utils/supplierOperations.ts';
const row={code:'001',barcode:'001',name:'Kopi',supplierCode:'S',supplier:'Supplier',unit:'pcs',units:{pcs:1,box:12},buyUnit:'box',shop:5,warehouse:10,stock:15,min:5,max:30,price:100.25};
const line={productId:'retail:001',sku:'001',barcode:'001',name:'Kopi',unit:'pcs',unitPrice:100,orderedQty:10,receivedGoodQty:6,damagedQty:4};
const po={id:'po',poNumber:'PO-1',supplierId:'retail:S',supplierName:'Supplier',status:'discrepancy',createdAt:'2026-12-14',expectedDate:'2026-12-15',includeTax:false,notes:'',items:[line]};
test('live master retains fractional stock for manual ordering and never adds receipt quantities to official stock',()=>{
 const r=mapRetailMaster([row,{...row,code:'002',barcode:'002',stock:15.5,shop:5.5}],'2026-12-14T08:00:00Z');
 assert.equal(r.products.length,2);assert.equal(r.skipped.length,0);assert.equal(r.products[1].manualOrder,true);assert.equal(r.products[1].stock,15.5);
 assert.equal(r.products[0].buyPrice,100);assert.equal(r.products[0].stock,15);
 const fresh=mapRetailMaster([{...row,shop:11,stock:21}],'2026-12-14T10:00:00Z').products[0];
 assert.equal(fresh.stock,21);assert.deepEqual(fresh.retail.movements,[]);
});
test('invoice matches received good qty, prevents duplicate/overbilling/overpayment',()=>{
 const input={number:'INV-1',date:'2026-12-14',termDays:14,amount:600,lines:[{productId:line.productId,qty:6}]};
 const invoice=createInvoice([po],po,input,'inv1');
 assert.equal(expectedInvoiceAmount(po,0,600),invoice.expectedAmount);
 assert.equal(invoice.expectedAmount,600);assert.equal(invoice.dueDate,'2026-12-28');
 const updated={...po,invoices:[invoice]};
 assert.throws(()=>createInvoice([updated],updated,{...input,number:'INV-2'},'inv2'));
 assert.throws(()=>createInvoice([updated],updated,input,'inv2'));
 const paid=recordPayment(invoice,{date:'2026-12-14',amount:300,reference:'TRF-1'});
 assert.equal(paid.payments.length,1);
 assert.throws(()=>recordPayment(paid,{date:'2026-12-14',amount:301,reference:'TRF-2'}));
 assert.throws(()=>recordPayment({...invoice,amount:700},{date:'2026-12-14',amount:300,reference:'TRF-1'}));
});
test('return replacement cannot exceed damaged qty and credits good stock once',()=>{
 const r=createReturn(po,{productId:line.productId,qty:4,reason:'Rusak',reference:'RT1'},'r1');
 assert.throws(()=>receiveReplacement(r,'r1','SJ2'));
 assert.throws(()=>createReturn(r,{productId:line.productId,qty:1,reason:'Rusak',reference:'RT2'},'r2'));
 const sent=dispatchReturn(r,'r1');
 const result=receiveReplacement(sent,'r1','SJ2');
 assert.equal(result.order.items[0].receivedGoodQty,10);assert.equal(result.order.items[0].damagedQty,0);
 assert.equal(result.order.status,'completed');assert.equal(result.stockDelta.get(line.productId),4);
 assert.throws(()=>receiveReplacement(result.order,'r1','SJ2'));
});import {validWorkspace} from '../server/workspace.ts';

test('SQLite validates invoice, payment, return and retail movement records',()=>{
 const imported=mapRetailMaster([row],'2026-12-14T10:00:00Z').products[0];
 const invoice=createInvoice([po],po,{number:'INV-1',date:'2026-12-14',termDays:14,amount:600,lines:[{productId:line.productId,qty:6}]},'inv1');
 const order={...po,invoices:[invoice]};
 assert.equal(validWorkspace({products:[imported],orders:[order]}),true);
 assert.equal(validWorkspace({products:[imported],orders:[{...order,invoices:[{...invoice,payments:[{amount:601,date:'2026-12-14',reference:'TRF1'}]}]}]}),false);
 assert.equal(validWorkspace({products:[imported],orders:[{...order,invoices:[{...invoice,expectedAmount:1}]}]}),false);
 assert.equal(validWorkspace({products:[imported],orders:[{...order,replacementReturns:[{id:'r',productId:line.productId,qty:5,reason:'Rusak',reference:'RT1',status:'requested',createdAt:'2026-12-14T10:00:00Z'}]}]}),false);
 assert.equal(validWorkspace({products:[{...imported,retail:{...imported.retail,shop:99}}],orders:[order]}),false);
});
