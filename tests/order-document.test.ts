import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderDocumentHtml,orderDocumentText,orderDocumentNumber,orderDocumentVersion} from '../src/utils/orderDocument.ts';
const order={id:'p',poNumber:'PO-1',supplierId:'s',supplierName:'A & B',status:'draft',createdAt:'2026-12-14',expectedDate:'2026-12-15',includeTax:false,discount:100,taxAmount:50,notes:'<script>alert(1)</script>',items:[{productId:'b',sku:'001',barcode:'001',name:'<b>Barang</b>',unit:'box',unitPrice:500,orderedQty:2,unitFactor:12,baseUnit:'pcs'}]};
test('PO document has isolated markup, draft status, amounts and escaped input',()=>{
 const html=orderDocumentHtml(order,{companyName:'Toko & Co',address:'',contact:''});
 assert.ok(html.includes('PURCHASE ORDER'));assert.ok(html.includes('DRAFT'));assert.ok(html.includes('Toko &amp; Co'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));
 assert.ok(html.includes('12 pcs'));assert.ok(html.includes('950'));assert.ok(html.includes('<th>Keterangan</th>'));assert.ok(html.includes('<td>Isi 12 pcs</td>'));
 const txt=orderDocumentText(order);assert.ok(txt.includes(orderDocumentNumber(order)));assert.ok(txt.includes('2 box'));assert.ok(txt.includes('950'));
});

test('draft number is stable, final retains transaction number; print shows terms and barcode',()=>{
 const draft=orderDocumentNumber(order);
 assert.match(draft,/^DRAFT\/[0-9A-F]{10}$/);
 assert.equal(orderDocumentNumber({...order,notes:'edited'}),draft);
 assert.notEqual(orderDocumentNumber({...order,id:'another'}),draft);
 assert.equal(orderDocumentNumber({...order,status:'sent'}),'PO-1');
 const html=orderDocumentHtml({...order,paymentTermDays:30});
 assert.ok(html.includes('30 hari'));assert.ok(html.includes('<th>Barcode</th>'));assert.ok(html.includes(draft));assert.ok(html.includes('DRAFT - BELUM FINAL'));
 assert.ok(orderDocumentHtml({...order,status:'sent'}).includes('PO-1'));
 assert.ok(!orderDocumentHtml({...order,status:'sent'}).includes('DRAFT - BELUM FINAL'));
});

test('PDF version includes document content and does not depend on receiving details',()=>{
 const version=orderDocumentVersion(order);
 assert.notEqual(orderDocumentVersion({...order,notes:'different'}),version);
 assert.notEqual(orderDocumentVersion({...order,items:[{...order.items[0],unitPrice:600}]}),version);
 assert.notEqual(orderDocumentVersion({...order,paymentTermDays:30}),version);
 assert.equal(orderDocumentVersion({...order,items:[{...order.items[0],receivedGoodQty:1}]}),version);
});

test('cancelled PO document shows reason and date, escapes it and omits signature block',()=>{
 const cancelled={...order,status:'cancelled',cancelReason:'Supplier <tidak> bisa',cancelledAt:'2026-12-20T03:00:00Z'};
 const html=orderDocumentHtml(cancelled);
 assert.ok(html.includes('DIBATALKAN'));
 assert.ok(html.includes('Supplier &lt;tidak&gt; bisa'));
 assert.ok(html.includes('20/12/2026'));
 assert.ok(!html.includes('<section class="sign">'));
 const txt=orderDocumentText(cancelled);
 assert.ok(txt.includes('Alasan pembatalan: Supplier <tidak> bisa'));
 assert.ok(txt.includes('Dibatalkan: 20/12/2026'));
 assert.notEqual(orderDocumentVersion(cancelled),orderDocumentVersion({...cancelled,cancelReason:'lain'}));
});

test('PO displays barcode only, falling back to SKU if barcode is absent',()=>{
 const item={...order.items[0],barcode:'8886022941123',sku:'2003420'};
 for(const status of ['draft','sent']){
  const html=orderDocumentHtml({...order,status,items:[item]});
  assert.ok(html.includes('<td>8886022941123</td>'));
  assert.ok(!html.includes('2003420'));
  for(const barcode of ['',undefined,'   ']){
   const fallback=orderDocumentHtml({...order,status,items:[{...item,barcode}]});
   assert.ok(fallback.includes('<td>2003420</td>'));
  }
 }
});
