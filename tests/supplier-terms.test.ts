import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setSupplierTerm,requireSupplierTerm,validateTermTransitions} from '../src/utils/supplierTerms.ts';
import {transactionsOnly} from '../src/utils/liveCatalog.ts';
import {createInvoice} from '../src/utils/supplierOperations.ts';
import {validWorkspace} from '../server/workspace.ts';
import {INITIAL_POS} from './fixtures/inventory.ts';
const base={...INITIAL_POS[0],id:'new',status:'draft',receivingLog:undefined,receipts:undefined,invoices:undefined,items:INITIAL_POS[0].items.map(i=>({...i,receivedGoodQty:undefined,damagedQty:undefined}))};
test('explicit cash zero is valid, missing and invalid terms are not',()=>{
 assert.throws(()=>requireSupplierTerm([],base.supplierId));
 for(const n of [-1,1.5,366,NaN])assert.throws(()=>setSupplierTerm([],base.supplierId,n));
 const cash=setSupplierTerm([],base.supplierId,0);
 assert.equal(requireSupplierTerm(cash,base.supplierId),0);
 assert.equal(requireSupplierTerm(setSupplierTerm(cash,base.supplierId,30),base.supplierId),30);
});
test('new PO and legacy draft transition require configured term; snapshot remains fixed',()=>{
 const terms=setSupplierTerm([],base.supplierId,30);
 const draft={...base,paymentTermDays:30};
 assert.throws(()=>validateTermTransitions([], [base], terms));
 assert.throws(()=>validateTermTransitions([], [{...draft,paymentTermDays:14}],terms));
 assert.doesNotThrow(()=>validateTermTransitions([], [draft],terms));
 assert.throws(()=>validateTermTransitions([base],[{...base,status:'sent'}],terms));
 assert.doesNotThrow(()=>validateTermTransitions([base],[{...draft,status:'sent'}],terms));
 const updated=setSupplierTerm(terms,base.supplierId,14);
 assert.doesNotThrow(()=>validateTermTransitions([draft],[{...draft,status:'sent'}],updated));
 assert.throws(()=>validateTermTransitions([draft],[{...draft,paymentTermDays:14}],updated));
 assert.equal(validWorkspace({products:[],orders:[draft],supplierTerms:terms}),true);
 assert.equal(validWorkspace({products:[],orders:[draft],supplierTerms:[...terms,...terms]}),false);
 assert.deepEqual(transactionsOnly({products:[],orders:[draft],supplierTerms:terms}).supplierTerms,terms);
});
test('invoice due date uses PO snapshot and rejects different term',()=>{
 const po={...base,status:'completed',paymentTermDays:30,items:[{...base.items[0],receivedGoodQty:base.items[0].orderedQty}]};
 const input={number:'INV',date:'2026-12-14',termDays:30,amount:1000,lines:[{productId:po.items[0].productId,qty:1}]};
 assert.equal(createInvoice([po],po,input,'i').dueDate,'2027-01-13');
 assert.throws(()=>createInvoice([po],po,{...input,termDays:0},'i'));
});
