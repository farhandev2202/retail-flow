import { Plus, Search, Send, Save, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {jakartaDate} from '../utils/dates';
import {ModalSurface} from './ModalSurface';
import {validateDraftMaster} from '../utils/liveCatalog';
import type { POItem, POStatus, Product, PurchaseOrder, Supplier, SupplierTerm } from '../types/inventory';
import { calcPOTotals, formatRupiah } from '../utils/format';
import { recommendedQuantity } from '../utils/workflow';
import { makeOrderItem, unitOptions, recommendedPurchaseUnit,suggestionForUnit,changeOrderUnit } from '../utils/units';
import {SupplierTermPopup} from './SupplierTermsView';
import {supplierTerm,termLabel} from '../utils/supplierTerms';
import {orderDocumentNumber} from '../utils/orderDocument';

interface CreatePOModalProps {
  suppliers: Supplier[];
  supplierTerms:SupplierTerm[];
  onSaveTerm:(id:string,days:number)=>boolean;
  termEnabled:boolean;
  busy:boolean;
  products: Product[];
  orders: PurchaseOrder[];
  prefillProductId?: string;
  initialDraft?: PurchaseOrder;
  defaultNote?:string;
  onClose: () => void;
  onSavePO: (po: Omit<PurchaseOrder, 'id' | 'poNumber' | 'createdAt'>) => void;
}

export function CreatePOModal({
  suppliers,
  supplierTerms,onSaveTerm,termEnabled,busy,
  products,
  orders,
  prefillProductId,
  initialDraft,
  defaultNote='',
  onClose,
  onSavePO,
}: CreatePOModalProps) {
  const prefillProduct = products.find((p) => p.id === prefillProductId);
  const initialSupplierId = initialDraft?.supplierId || prefillProduct?.defaultSupplierId || suppliers[0]?.id || '';

  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [termPopup,setTermPopup]=useState(false);
  const [pickerOpen,setPickerOpen]=useState(false);
  const [expectedDate, setExpectedDate] = useState(() => {
    if (initialDraft) return initialDraft.expectedDate;
    return jakartaDate(2);
  });
  const [discountText,setDiscountText]=useState(String(initialDraft?.discount??0));
  const [taxText,setTaxText]=useState(String(initialDraft?calcPOTotals(initialDraft.items,initialDraft.includeTax,initialDraft.discount,initialDraft.taxAmount).tax:0));
  const [notes, setNotes] = useState(initialDraft?.notes ?? defaultNote);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlySupplierItems, setOnlySupplierItems] = useState(true);

  const [items, setItems] = useState<POItem[]>(() => {
    if (initialDraft) return initialDraft.items.map(i=>{
      const p=products.find(p=>p.id===i.productId);
      const u=p&&unitOptions(p).find(u=>u.unit===i.unit);
      if(!p||!u||u.factor!==(i.unitFactor??1)||p.unit!==(i.baseUnit??i.unit))return {...i};
      try{return {...makeOrderItem(p,i.orderedQty,i.unit),unitPrice:i.unitPrice};}catch{return {...i};}
    });
    if (!prefillProduct) return [];
    const need=recommendedQuantity(prefillProduct,orders);
    const unit=recommendedPurchaseUnit(prefillProduct,need);
    const suggestedQty = Math.max(1,suggestionForUnit(prefillProduct,need,unit));
    return [makeOrderItem(prefillProduct,suggestedQty,unit)];
  });

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const termDays=initialDraft?.supplierId===supplierId&&initialDraft.paymentTermDays!==undefined?initialDraft.paymentTermDays:supplierTerm(supplierTerms,supplierId);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if(p.retail?.active===false)return false;
      if (onlySupplierItems && p.defaultSupplierId !== supplierId) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q) || (p.purchaseUnits??[]).some(u=>u.barcode?.toLowerCase().includes(q))
      );
    });
  }, [products, supplierId, onlySupplierItems, searchQuery]);

  const addProduct = (product: Product) => {
    setItems((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id ? { ...i, orderedQty: i.orderedQty + 1 } : i
        );
      }
      const need=recommendedQuantity(product,orders,initialDraft?.id);
      const unit=recommendedPurchaseUnit(product,need);
      return [...prev,makeOrderItem(product,Math.max(1,suggestionForUnit(product,need,unit)),unit)];
    });
  };

  const updateQty = (productId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setItems((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, orderedQty: nextQty } : i))
    );
  };

  let masterNotice='';
  if(initialDraft){
    try{validateDraftMaster(initialDraft.items,products);}
    catch{masterNotice='Master atau barcode draft berubah. Tinjau barang dan satuan sebelum menyimpan; harga negosiasi dan Qty dipertahankan.';}
  }
  const discount=Number(discountText), tax=Number(taxText);
  const subtotal=items.reduce((sum,i)=>sum+i.unitPrice*i.orderedQty,0);
  const amountsValid=items.every(i=>Number.isSafeInteger(i.unitPrice)&&i.unitPrice>=0&&Number.isSafeInteger(i.orderedQty)&&i.orderedQty>0)
    && items.every(i=>Number.isSafeInteger(i.orderedQty*(i.unitFactor??1)))
    && [subtotal,discount,tax,subtotal-discount+tax].every(n=>Number.isSafeInteger(n)&&n>=0)&&discount<=subtotal;
  const total=amountsValid?subtotal-discount+tax:0;

  const handleSubmit = (status: POStatus) => {
    if (!selectedSupplier || termDays===undefined || !termEnabled || !expectedDate || items.length === 0 || !amountsValid || items.some(i=>products.find(p=>p.id===i.productId)?.retail?.active===false)) return;
    onSavePO({
      supplierId: selectedSupplier.id,
      supplierName: selectedSupplier.name,
      paymentTermDays:termDays,
      status,
      expectedDate,
      includeTax:false,
      discount,
      taxAmount:tax,
      notes: notes.trim(),
      items,
    });
  };

  return (
    <ModalSurface labelledBy="create-po-title" onClose={onClose} busy={busy} wide>
      <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 w-full flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#DCE2E7] bg-[#F7F9FA] px-5 py-4">
          <div>
            <h2 id="create-po-title" className="text-lg font-semibold text-[#202D35]">
              {initialDraft ? 'Review & edit draft '+orderDocumentNumber(initialDraft) : 'Buat Purchase Order Baru'}
            </h2>
            <p className="text-xs text-[#52616E]">
              Periksa pesanan, lalu simpan draft atau tandai terkirim. Buka Detail untuk PDF setelah tersimpan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#52616E] hover:bg-[#DCE2E7]/60 hover:text-[#202D35]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 space-y-4">
          <div className="grid gap-3 rounded-md bg-[#F7F9FA] p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <label className="min-w-0 text-xs font-medium text-[#52616E]">Supplier tujuan
              <select aria-label="Supplier tujuan" value={supplierId} onChange={e=>setSupplierId(e.target.value)} className="po-review-field mt-1">
                {suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {selectedSupplier?.contactPerson&&<span className="mt-1 block">PIC: {selectedSupplier.contactPerson}{selectedSupplier.phone?' · '+selectedSupplier.phone:''}</span>}
            </label>
            <label className="text-xs font-medium text-[#52616E]">Estimasi barang tiba
              <input aria-label="Estimasi barang tiba" type="date" value={expectedDate} onChange={e=>setExpectedDate(e.target.value)} className="po-review-field mt-1"/>
            </label>
            <div className="min-w-0 text-xs text-[#52616E]">
              <p className="font-medium">Termin pembayaran</p>
              <p className="mt-1 text-sm font-semibold text-[#202D35]">{termLabel(termDays)}</p>
              {selectedSupplier&&termDays===undefined&&<button type="button" disabled={!termEnabled} onClick={()=>setTermPopup(true)} className="mt-1 min-h-10 rounded-md border border-[#BCC8D1] bg-white px-3 font-medium disabled:opacity-50">Atur termin</button>}
            </div>
          </div>
          {masterNotice&&<p role="status" className="rounded-md border border-[#DCE2E7] bg-[#F7F9FA] px-3 py-2 text-xs text-[#52616E]">{masterNotice}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Daftar pesanan <span className="font-normal text-[#52616E]">({items.length} jenis)</span></h3>
            <button type="button" onClick={()=>{setSearchQuery('');setPickerOpen(true);}} className="btn-press inline-flex min-h-11 items-center gap-2 rounded-md border border-[#BCC8D1] bg-white px-3 text-sm font-medium text-[#216B57]"><Plus className="h-4 w-4" aria-hidden="true"/>Tambah barang</button>
          </div>
          {items.length===0?<div className="rounded-md border border-dashed border-[#BCC8D1] p-6 text-center text-sm text-[#52616E]">Belum ada barang. Pilih Tambah barang untuk membuat pesanan.</div>:
          <div className="table-scroll relative rounded-md border border-[#DCE2E7]" role="region" tabIndex={0} aria-label="Tabel daftar pesanan">
            <table className="po-review-table w-full text-sm">
              <thead className="bg-[#F4F6F8] text-left text-xs text-[#52616E]"><tr>
                <th scope="col">Barang / SKU</th><th scope="col">Satuan order</th><th scope="col" className="text-right">Qty</th><th scope="col" className="text-right">Harga / satuan</th><th scope="col" className="text-right">Subtotal</th><th scope="col"><span className="sr-only">Aksi</span></th>
              </tr></thead>
              <tbody className="divide-y divide-[#DCE2E7]">
                {items.map(item=>{
                  const product=products.find(p=>p.id===item.productId);
                  const options=product?unitOptions(product):[];
                  return <tr key={item.productId}>
                    <th scope="row" className="text-left font-medium">{item.name}<span className="block text-xs font-normal text-[#52616E]">{item.sku}</span></th>
                    <td>{product&&options.length>=2?<select aria-label={'Satuan draft '+item.name} value={item.unit} onChange={e=>{try{const next=changeOrderUnit(product,item,e.target.value);setItems(prev=>prev.map(i=>i.productId===item.productId?next:i));}catch(error){window.alert(error instanceof Error?error.message:'Konversi tidak valid.');}}} className="po-review-field">
                      {!options.some(u=>u.unit===item.unit)&&<option value={item.unit}>{item.unit} (snapshot lama)</option>}
                      {options.map(u=><option key={u.unit} value={u.unit}>{u.unit}{u.factor>1?' × '+u.factor:''}</option>)}
                    </select>:<span>{item.unit}</span>}</td>
                    <td><input aria-label={'Qty draft '+item.name} type="number" min={1} step={1} value={item.orderedQty} onChange={e=>updateQty(item.productId,Math.max(1,Number(e.target.value)||1))} className="po-review-field text-right tabular-nums"/></td>
                    <td><input aria-label={'Harga beli '+item.name} type="number" min={0} step={1} value={Number.isFinite(item.unitPrice)?item.unitPrice:''} onChange={e=>{const v=e.target.valueAsNumber;setItems(prev=>prev.map(i=>i.productId===item.productId?{...i,unitPrice:v}:i));}} className="po-review-field text-right tabular-nums"/></td>
                    <td className="text-right font-semibold tabular-nums whitespace-nowrap">{formatRupiah(item.unitPrice*item.orderedQty)}</td>
                    <td><button type="button" aria-label={'Hapus '+item.name} onClick={()=>updateQty(item.productId,0)} className="min-h-11 rounded-md px-2 text-xs font-medium text-[#9B2C2C] hover:bg-[#FDECEC]">Hapus</button></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
            <label className="text-xs font-medium text-[#52616E]">Catatan supplier / gudang (opsional)
              <textarea aria-label="Catatan supplier / gudang" rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Instruksi pengiriman atau pemeriksaan barang..." className="po-review-field mt-1 resize-y"/>
            </label>
            <div className="space-y-3 border-t border-[#DCE2E7] pt-3 sm:border-t-0 sm:border-l sm:pl-4 sm:pt-0">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[#52616E]">Diskon (Rp)<input aria-label="Diskon nominal" type="number" min={0} step={1} value={discountText} onChange={e=>setDiscountText(e.target.value)} className="po-review-field mt-1 text-right"/></label>
                <label className="text-xs text-[#52616E]">Pajak (Rp)<input aria-label="Pajak nominal" type="number" min={0} step={1} value={taxText} onChange={e=>setTaxText(e.target.value)} className="po-review-field mt-1 text-right"/></label>
              </div>
              {!amountsValid&&<p role="alert" className="text-xs text-[#9B2C2C]">Periksa harga, jumlah, diskon dan pajak. Diskon tidak boleh melebihi subtotal.</p>}
              <dl className="space-y-1 text-sm text-[#52616E]">
                <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd className="tabular-nums">{formatRupiah(subtotal)}</dd></div>
                <div className="flex justify-between gap-2"><dt>Diskon</dt><dd>{formatRupiah(discount)}</dd></div>
                <div className="flex justify-between gap-2"><dt>Pajak</dt><dd>{formatRupiah(tax)}</dd></div>
              </dl>
            </div>
          </div>
        </div>
        {pickerOpen&&<ModalSurface labelledBy="po-picker-title" onClose={()=>setPickerOpen(false)}>
          <div onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setPickerOpen(false);}}} className="flex min-h-0 max-h-[calc(100dvh-2rem)] flex-col">
            <div className="flex items-center justify-between border-b border-[#DCE2E7] px-4 py-3">
              <h3 id="po-picker-title" className="font-semibold">Tambah barang dari katalog</h3>
              <button type="button" aria-label="Tutup katalog pilihan" onClick={()=>setPickerOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-[#E9EEF1]"><X className="h-5 w-5"/></button>
            </div>
            <div className="space-y-2 border-b border-[#DCE2E7] p-3">
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52616E]"/><input aria-label="Cari barang untuk PO" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} placeholder="Nama, SKU, barcode..." className="po-review-field pl-9"/></div>
              <label className="flex items-center gap-2 text-sm text-[#52616E]"><input type="checkbox" checked={onlySupplierItems} onChange={e=>setOnlySupplierItems(e.target.checked)} className="accent-[#216B57]"/>Hanya barang supplier ini</label>
              <p className="text-xs text-[#52616E]" role="status">{filteredProducts.length} barang cocok{filteredProducts.length>100?' · Menampilkan 100 pertama; gunakan pencarian.':''}</p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[#DCE2E7] px-3">
              {filteredProducts.length===0?<p className="p-4 text-sm text-[#52616E]">Tidak ada barang yang cocok. Coba matikan filter supplier.</p>:filteredProducts.slice(0,100).map(p=>{
                const inOrder=items.find(i=>i.productId===p.id);
                return <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0"><p className="break-words text-sm font-medium">{p.name}</p><p className="text-xs text-[#52616E]">{p.sku} · {formatRupiah(p.buyPrice)} / {p.unit} · Stok {p.stock}</p></div>
                  <button type="button" aria-label={'Tambah '+p.name} onClick={()=>addProduct(p)} className={'min-h-11 shrink-0 rounded-md px-3 text-xs font-medium '+(inOrder?'bg-[#E3EFEA] text-[#216B57]':'bg-[#E9EEF1] text-[#202D35]')}>{inOrder?'Terpilih ('+inOrder.orderedQty+')':'Tambah'}</button>
                </div>;
              })}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#DCE2E7] p-3"><p className="text-sm text-[#52616E]" role="status">{items.length} jenis dalam pesanan</p><button type="button" onClick={()=>setPickerOpen(false)} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white">Selesai</button></div>
          </div>
        </ModalSurface>}

        {termPopup&&selectedSupplier&&<SupplierTermPopup key={supplierId} suppliers={[selectedSupplier]} terms={supplierTerms} enabled={termEnabled} onSave={onSaveTerm} onClose={()=>setTermPopup(false)}/>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE2E7] bg-[#F7F9FA] px-3 py-3 sm:px-5">
          <div className="min-w-0"><p className="text-xs text-[#52616E]">Total estimasi</p><p className="text-lg font-semibold tabular-nums text-[#216B57]">{formatRupiah(total)}</p></div>
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-press min-h-[44px] rounded-md px-4 py-2 text-sm font-medium text-[#52616E] hover:bg-[#DCE2E7]/60"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={items.length === 0 || !amountsValid || termDays===undefined || !termEnabled}
            onClick={() => handleSubmit('draft')}
            className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#BCC8D1] bg-white px-4 py-2 text-sm font-medium text-[#202D35] hover:bg-[#E9EEF1] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            Simpan Draft
          </button>
          <button
            type="button"
            disabled={items.length === 0 || !amountsValid || termDays===undefined || !termEnabled}
            onClick={() => handleSubmit('sent')}
            className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#216B57] px-4 py-2 text-sm font-medium text-white hover:bg-[#195344] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Tandai PO Terkirim
          </button>
          </div>
        </div>
      </div>
    </ModalSurface>
  );
}
