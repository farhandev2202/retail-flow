import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkspaceStore,validWorkspace} from '../server/workspace.ts';
import {transactionsOnly} from '../src/utils/liveCatalog.ts';
import {profileFromHeader,validCompanyProfile,documentHeaderFromProfile,nextPOSequence,formatPONumber,companyBrand} from '../src/utils/companyProfile.ts';
import {orderDocumentHtml,orderDocumentVersion} from '../src/utils/orderDocument.ts';
const legacy={companyName:'Demo Retail',address:'Jl. Contoh',contact:'08123'};
const profile={...profileFromHeader(legacy),companyName:'PT Contoh',branch:'Gudang 2',email:'ops@example.test',npwp:'12345',poPrefix:'KL-PO',signatory:'Purchasing A',signatoryTitle:'Manager',defaultNote:'Periksa barang.',showNpwp:true};
const item={productId:'p',sku:'P',barcode:'001',name:'Barang',unit:'PCS',unitPrice:100,orderedQty:1};
const order={id:'o',poNumber:'PO-2026-0007',supplierId:'s',supplierName:'Supplier',status:'sent',createdAt:'2026-12-16T00:00:00Z',expectedDate:'2026-12-17',includeTax:false,notes:'',items:[item],documentHeader:legacy};
test('company fields validated; sequential number is monotonic even after prefix changes',()=>{
 assert.ok(validCompanyProfile(profile));
 for(const bad of [{...profile,poPrefix:'../PO'},{...profile,companyName:' '},{...profile,address:''},{...profile,logo:'data:image/svg+xml;base64,AAAA'},{...profile,email:'bad email'}])assert.equal(validCompanyProfile(bad),false);
 assert.equal(nextPOSequence([order,{...order,poNumber:'KL-PO-2026-0012'},{...order,poNumber:'PO-2025-9999'}],'2026'),13);
 assert.equal(formatPONumber(profile.poPrefix,'2026',13),'KL-PO-2026-0013');
 assert.deepEqual(companyBrand(profile),{companyName:'PT Contoh',branch:'Gudang 2',logo:''});
 const withOfficers={...profile,adminName:'Admin A',warehouseOfficerName:'Gudang B'};
 assert.ok(validCompanyProfile(withOfficers));
 assert.deepEqual(companyBrand(withOfficers),{companyName:'PT Contoh',branch:'Gudang 2',logo:'',warehouseOfficer:'Gudang B'});
 assert.equal(validCompanyProfile({...profile,adminName:'x'.repeat(121)}),false);
});
test('profile round trips SQLite, is backed up and restored; final historical identity stays unchanged',()=>{
 const dir=mkdtempSync(join(tmpdir(),'tester-profile-')),db=createWorkspaceStore(join(dir,'main.sqlite'));
 try{
  const original={products:[],orders:[order]};db.save(0,original);
  const next=transactionsOnly({...original,companyProfile:profile});
  assert.ok(validWorkspace(next));db.save(1,next);
  assert.deepEqual(db.read().state.companyProfile,profile);
  assert.deepEqual(db.read().state.orders,[order]);
  const filename=join(dir,'backup.sqlite');db.backup(filename);
  const changed={...profile,companyName:'New Co'};db.save(2,{...next,companyProfile:changed});
  db.restore(3,filename,join(dir,'safety.sqlite'),transactionsOnly);
  assert.deepEqual(db.read().state.companyProfile,profile);
  assert.deepEqual(db.read().state.orders,[order]);
  const historical=orderDocumentHtml(order,documentHeaderFromProfile(changed));
  assert.ok(historical.includes('Demo Retail'));assert.ok(!historical.includes('New Co'));
  const fresh={...order,documentHeader:documentHeaderFromProfile(profile)};
  const html=orderDocumentHtml(fresh);for(const s of ['PT Contoh','Gudang 2','ops@example.test','12345','Purchasing A','Manager'])assert.ok(html.includes(s),s);
  assert.ok(!orderDocumentHtml({...fresh,documentHeader:{...fresh.documentHeader,showNpwp:false}}).includes('12345'));
  assert.notEqual(orderDocumentVersion(fresh),orderDocumentVersion({...fresh,documentHeader:{...fresh.documentHeader,branch:'Changed'}}));
 }finally{db.close();rmSync(dir,{recursive:true,force:true})}
});

test('receipt and return documents use PO identity, original receipt quantities and escaped text',async()=>{
 const {receiptDocumentHtml,returnDocumentHtml}=await import('../src/utils/auxiliaryDocuments.ts');
 const header=documentHeaderFromProfile(profile),o={...order,documentHeader:header};
 const receipt={checkedAt:'2026-12-16T05:00:00Z',checkedBy:'Staff',deliveryNoteNo:'SJ<1>',summaryNote:'<script>',hasDiscrepancy:true,items:[{productId:'p',goodQty:1,damagedQty:0}]};
 const h=receiptDocumentHtml({...o,corrections:[{productId:'p',previous:1,qty:0,reason:'Koreksi',at:'2026-12-16'}]},receipt);
 for(const text of ['PT Contoh','BUKTI PENERIMAAN','SJ&lt;1&gt;','&lt;script&gt;','pemeriksaan awal','riwayat koreksi'])assert.ok(h.includes(text),text);
 const ret=returnDocumentHtml(o,{id:'r',productId:'p',qty:1,reason:'Rusak',reference:'R-1',status:'requested',createdAt:'2026-12-16T05:00:00Z'});
 for(const text of ['PT Contoh','BUKTI RETUR SUPPLIER','R-1','Rusak','PCS'])assert.ok(ret.includes(text),text);
});
