import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PurchaseOrder} from '../src/types/inventory.ts';
import {applyReceipt,canReceiveOrder,isOpenReceipt} from '../src/utils/operations.ts';
import {createInvoice} from '../src/utils/supplierOperations.ts';
import {submitRealization} from '../server/realization-api.ts';
import {validWorkspace} from '../server/workspace.ts';

const order:PurchaseOrder={id:'a',poNumber:'PO-1',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-01',expectedDate:'2026-12-02',includeTax:false,notes:'',paymentTermDays:30,items:[{productId:'p',name:'Barang',sku:'p',barcode:'p',unit:'PCS',orderedQty:10,unitPrice:5000}]};
function pendingOrder(){
 let state={products:[],orders:[structuredClone(order)]};
 const store={read:()=>({revision:1,state}),save:(_revision:number,next:typeof state)=>{state=next;return {revision:2,state};}};
 submitRealization(store,{revision:1,poId:'a',checkedBy:'Gudang',deliveryNoteNo:'SJ',invoiceNumber:'F-1',invoiceDate:'2026-12-02',discount:0,tax:0,lines:[{productId:'p',goodBase:10,damagedBase:0,basePrice:5000,reason:''}]},[]);
 assert.equal(validWorkspace(state),true);
 return state.orders[0];
}

test('ordinary receiving excludes pending and returned realizations without blocking realization validation',()=>{
 assert.equal(canReceiveOrder(order),true);
 const pending=pendingOrder();
 for(const status of ['pending','returned'] as const){
  const locked={...pending,realizations:pending.realizations!.map(r=>({...r,status}))};
  assert.equal(isOpenReceipt(locked),true);
  assert.equal(canReceiveOrder(locked),false);
  assert.equal([locked].filter(canReceiveOrder).find(o=>o.id===locked.id),undefined);
  assert.throws(()=>applyReceipt(locked,locked.items.map(i=>({...i,receivedGoodQty:10,damagedQty:0})),{checkedBy:'Admin',deliveryNoteNo:'SJ-2',summaryNote:''}),/Penerimaan tidak valid/);
 }
});

test('ordinary invoice rejects reserved realization numbers before state changes',()=>{
 const pending=pendingOrder();
 const received:PurchaseOrder={...structuredClone(order),id:'b',poNumber:'PO-2',status:'completed',items:order.items.map(i=>({...i,receivedGoodQty:10}))};
 const input={number:' f-1 ',date:'2026-12-02',termDays:30,amount:50000,lines:[{productId:'p',qty:10}]};
 const before=structuredClone([pending,received]);
 assert.throws(()=>createInvoice([pending,received],received,input,'invoice-b'),/Nomor faktur sudah digunakan/);
 assert.deepEqual([pending,received],before);
 const returned={...pending,realizations:pending.realizations!.map(r=>({...r,status:'returned' as const,reviewedAt:r.submittedAt,reviewedBy:'Admin',reviewReason:'Revisi'}))};
 const invoice=createInvoice([returned,received],received,input,'invoice-b');
 assert.equal(validWorkspace({products:[],orders:[returned,{...received,invoices:[invoice]}]}),true);
 assert.doesNotThrow(()=>createInvoice([{...pending,supplierId:'other'},received],received,input,'invoice-b'));
 const approved={...pending,status:'completed' as const,realizations:pending.realizations!.map(r=>({...r,status:'approved' as const,reviewedAt:r.submittedAt,reviewedBy:'Admin',reviewReason:'',lines:r.lines.map(l=>({...l,goodBase:0,amount:0,reason:'Barang tidak tersedia'})),subtotal:0,total:0}))};
 assert.equal(validWorkspace({products:[],orders:[approved,received]}),true);
 assert.throws(()=>createInvoice([approved,received],received,input,'invoice-b'),/Nomor faktur sudah digunakan/);
});
