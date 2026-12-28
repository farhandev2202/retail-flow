import { Search } from 'lucide-react';
import { useState,useMemo,useEffect,useRef } from 'react';
import type { Product, Supplier, PurchaseOrder, SupplierTerm } from '../types/inventory';
import { openOrderIndex,indexedOpenQuantity,recommendedFromOpen } from '../utils/workflow';
import { purchaseUnitPrice, suggestionForUnit, unitOptions,recommendedPurchaseUnit } from '../utils/units';
import type { SelectedOrderItem } from '../utils/workflow';
import { formatRupiah } from '../utils/format';
import {SupplierTermPopup} from './SupplierTermsView';
import {MinMaxEditor} from './MinMaxEditor';
import {stockLimitCode,type StockLimits} from '../utils/stockLimitEdit';
import {jakartaDate,validDate} from '../utils/dates';
import {supplierTerm,termLabel} from '../utils/supplierTerms';
import {clearCatalogSelection,readCatalogSelection,saveCatalogSelection} from '../utils/catalogSelection';

interface CatalogStockViewProps {
  products: Product[];
  suppliers: Supplier[];
  orders: PurchaseOrder[];
  supplierTerms:SupplierTerm[];
  onSaveTerm:(id:string,days:number)=>boolean;
  onBulkDraft: (items: SelectedOrderItem[]) => Promise<boolean>;
  onMinMaxSaved:(limits:StockLimits)=>void;
  ready:boolean;
  loading:boolean;
  error:string;
}

export function CatalogStockView({ products, suppliers, orders, supplierTerms,onSaveTerm,onBulkDraft,onMinMaxSaved, ready,loading,error }: CatalogStockViewProps) {
  const [editingMinMax,setEditingMinMax]=useState<string|null>(null);
  const editingProduct=editingMinMax?products.find(p=>p.sku===editingMinMax):undefined;
  const [search, setSearch] = useState('');
  const today=jakartaDate();
  const [from,setFrom]=useState(()=>today.slice(0,8)+'01');
  const [to,setTo]=useState(today);
  const [period,setPeriod]=useState(()=>({from:today.slice(0,8)+'01',to:today}));
  const [sales,setSales]=useState<{period:typeof period;values:Map<string,number|null>}|null>(null);
  const [salesError,setSalesError]=useState('');
  const [salesLoading,setSalesLoading]=useState(true);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    const c=new AbortController();controller.current=c;
    const requested=period;
    fetch('/api/retail/sales?'+new URLSearchParams(requested),{signal:c.signal,cache:'no-store'}).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??'Penjualan gagal dibaca.');
      if(data.from!==requested.from||data.to!==requested.to||!Array.isArray(data.rows)||!data.rows.every((r:{code?:unknown;qty?:unknown})=>r&&typeof r.code==='string'&&(r.qty===null||typeof r.qty==='number'&&Number.isFinite(r.qty))))throw new Error('Format penjualan tidak valid.');
      if(!c.signal.aborted)setSales({period:requested,values:new Map<string,number|null>(data.rows.map((r:{code:string;qty:number|null})=>[r.code.trim(),r.qty]))});
    }).catch(err=>{if(!c.signal.aborted)setSalesError(err instanceof Error?err.message:'Penjualan gagal dibaca.');}).finally(()=>{if(!c.signal.aborted)setSalesLoading(false);});
    return()=>c.abort();
  },[period]);
  function applySalesPeriod(){
    if(!validDate(from)||!validDate(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000+1>366){setSalesError('Pilih periode tanggal yang valid (maksimal 366 hari).');return;}
    controller.current?.abort();setSales(null);setSalesError('');setSalesLoading(true);setPeriod({from,to});
  }
  const [initialSelection]=useState(()=>readCatalogSelection());
  const [selected, setSelected] = useState<string[]>(initialSelection.selected);
  const [quantities, setQuantities] = useState<Record<string, string>>(initialSelection.quantities);
  const [chosenSuppliers,setChosenSuppliers]=useState<Record<string,string>>(initialSelection.chosenSuppliers);
  const [chosenUnits,setChosenUnits]=useState<Record<string,string>>(initialSelection.chosenUnits);
  const existingIds=useMemo(()=>new Set(products.map(p=>p.id)),[products]);
  const activeSelected=useMemo(()=>selected.filter(id=>existingIds.has(id)),[selected,existingIds]);
  useEffect(()=>{
    if(loading||error)return;
    saveCatalogSelection({selected:activeSelected,quantities,chosenSuppliers,chosenUnits});
  },[activeSelected,quantities,chosenSuppliers,chosenUnits,loading,error]);
  const [supplierId, setSupplierId] = useState('');
  const [onlyReorder, setOnlyReorder] = useState(false);
  const [page,setPage]=useState(1);
  const [termPopup,setTermPopup]=useState(false);
  const q = search.trim().toLowerCase();
  const supplierNames = new Map(suppliers.map(s => [s.id, s.name]));
  const selectedSupplier=(p:Product)=>p.defaultSupplierId||chosenSuppliers[p.id]||'';
  const reservations=useMemo(()=>{const index=openOrderIndex(orders);return new Map(products.map(p=>[p.id,indexedOpenQuantity(p,index)]));},[products,orders]);
  const needs=useMemo(()=>new Map(products.map(p=>[p.id,recommendedFromOpen(p,reservations.get(p.id)??0)])),[products,reservations]);
  const selectedUnit=(p:Product)=>unitOptions(p).some(u=>u.unit===chosenUnits[p.id])?chosenUnits[p.id]:recommendedPurchaseUnit(p,needs.get(p.id)??0);
  const suggestions = new Map(products.map(p => [p.id, suggestionForUnit(p,needs.get(p.id)??0,selectedUnit(p))]));
  const filtered = products.filter(p =>
    (!supplierId || selectedSupplier(p) === supplierId) &&
    (!onlyReorder || (needs.get(p.id) ?? 0) > 0) &&
    [p.name, p.sku, p.barcode, ...(p.purchaseUnits??[]).map(u=>u.barcode??''), supplierNames.get(p.defaultSupplierId) ?? ''].some(value => value.toLowerCase().includes(q))
  );
  const quantity = (id: string) => quantities[id] ?? String(suggestions.get(id) ?? 0);
  const chosen = products.filter(p => activeSelected.includes(p.id));
  const missingSupplier=chosen.some(p=>!supplierNames.has(selectedSupplier(p)));
  const invalid = missingSupplier||activeSelected.length!==chosen.length || chosen.some(p => p.retail?.active===false || !Number.isSafeInteger(Number(quantity(p.id))) || Number(quantity(p.id)) <= 0);
  const pageCount=Math.max(1,Math.ceil(filtered.length/50));
  const currentPage=Math.min(page,pageCount);
  const pageItems=filtered.slice((currentPage-1)*50,currentPage*50);
  const selectable=pageItems.filter(p=>!p.retail||p.retail.active);
  const allVisible = selectable.length > 0 && selectable.every(p => activeSelected.includes(p.id));
  const supplierCount = new Set(chosen.map(selectedSupplier).filter(Boolean)).size;
  const selectedSuppliers=new Set(chosen.map(selectedSupplier).filter(Boolean));
  const selectedSupplierRows=suppliers.filter(s=>selectedSuppliers.has(s.id));
  const missingTerms=selectedSupplierRows.filter(s=>supplierTerm(supplierTerms,s.id)===undefined);
  const estimate=chosen.reduce((sum,p)=>sum+(purchaseUnitPrice(p,selectedUnit(p))??0)*Number(quantity(p.id)),0);
  const fmt = (n: number) => n.toLocaleString('id-ID');

  function selectItems(ids: string[], checked: boolean) {
    setSelected(prev => checked ? [...new Set([...prev, ...ids])] : prev.filter(id => !ids.includes(id)));
    if (checked) {
      const idsSet=new Set(ids);
      setChosenUnits(prev=>{const next={...prev};for(const p of products)if(idsSet.has(p.id)&&next[p.id]===undefined)next[p.id]=selectedUnit(p);return next;});
      setQuantities(prev => {
      const next = { ...prev };
      for (const id of ids) if (next[id] === undefined) next[id] = String(Math.max(1, suggestions.get(id) ?? 0));
      return next;
      });
    }
  }

  function changeUnit(p:Product,unit:string){
    if(!unitOptions(p).some(u=>u.unit===unit))return;
    const suggested=suggestionForUnit(p,needs.get(p.id)??0,unit);
    setChosenUnits(prev=>({...prev,[p.id]:unit}));
    setQuantities(prev=>({...prev,[p.id]:String(suggested)}));
  }

  function clearSelection(){
    clearCatalogSelection();
    setSelected([]);setQuantities({});setChosenSuppliers({});setChosenUnits({});
  }

  async function createDrafts() {
    if (!ready || !chosen.length || invalid) return;
    if(missingTerms.length){setTermPopup(true);return;}
    setTermPopup(false);
    if (await onBulkDraft(chosen.map(p => ({ productId: p.id, qty: Number(quantity(p.id)), unit:selectedUnit(p),supplierId:selectedSupplier(p) })))) {
      clearSelection();
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Katalog Barang</h1>
          <p className="mt-1 text-sm text-[#52616E]">{fmt(products.length)} barang · {fmt(products.filter(p => (needs.get(p.id) ?? 0) > 0).length)} perlu order</p>
        </div>
      </div>

      <details className="text-xs text-[#52616E]"><summary className="cursor-pointer">Cara menghitung saran order</summary><p className="mt-1">Stok efektif = stok toko + gudang + sisa PO aktif (termasuk draft). Saran = Max − stok efektif, minimal 0. Satuan awal selalu memakai satuan beli valid dari master; fallback ke satuan dasar bila kemasan tidak valid. Saran order dalam kemasan utuh: sisa sampai setengah isi kemasan tidak menambah; lebih dari setengah isi kemasan menambah 1. Setengah tepat dibulatkan turun, dan kekurangan positif minimal 1 kemasan. Contoh 1 dus = 12 pcs: 13 → 2 dus (lebih 11), 18 → 2 dus (lebih 6), 24 → 2 dus (pas). Catat penerimaan pada sistem retail sebelum memesan ulang.</p></details>
      {error&&<p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Koneksi MySQL gagal. {error} Buka kembali halaman katalog atau reload browser untuk mencoba lagi.</p>}

      <div className="rounded-lg border border-[#DCE2E7] bg-white">
        <div className="catalog-toolbar border-b border-[#DCE2E7] p-3">
          <div className="catalog-search min-w-0">
            <label htmlFor="catalog-search" className="catalog-label">Cari barang</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52616E]" aria-hidden="true"/>
              <input id="catalog-search" aria-label="Cari barang" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Nama, SKU, barcode..." className="catalog-field w-full pl-9 pr-3"/>
            </div>
          </div>
          <label className="min-w-0 catalog-label">Supplier
            <select aria-label="Filter supplier" value={supplierId} onChange={e=>{setSupplierId(e.target.value);setPage(1);}} className="catalog-field w-full px-3"><option value="">Semua supplier</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="catalog-label">Kebutuhan
            <select aria-label="Filter kebutuhan order" value={onlyReorder?'recommended':'all'} onChange={e=>{setOnlyReorder(e.target.value==='recommended');setPage(1);}} className="catalog-field w-full px-3"><option value="all">Semua barang</option><option value="recommended">Perlu order</option></select>
          </label>
          <form onSubmit={e=>{e.preventDefault();applySalesPeriod();}} className="catalog-period">
            <label className="catalog-label">Penjualan dari
              <input aria-label="Penjualan dari tanggal" type="date" required value={from} max={to} onChange={e=>setFrom(e.target.value)} className="catalog-field w-full px-2"/>
            </label>
            <label className="catalog-label">Sampai
              <input aria-label="Penjualan sampai tanggal" type="date" required min={from} value={to} onChange={e=>setTo(e.target.value)} className="catalog-field w-full px-2"/>
            </label>
            <button type="submit" className="catalog-field btn-press bg-[#216B57] px-3 font-medium text-white hover:bg-[#195344]">Tampilkan</button>
          </form>
          <div className="catalog-sales-status text-xs text-[#52616E]">
            <p role="status">{salesLoading?'Memuat penjualan...':sales?'Periode '+sales.period.from+' s.d. '+sales.period.to:''}</p>
            {salesError&&<p role="alert" className="text-amber-900">{salesError}</p>}
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel katalog barang, dapat digulir" className="table-scroll catalog-table-scroll">
          <table className="catalog-table w-full border-collapse text-left text-sm">
            <colgroup><col style={{width:40}}/><col style={{width:"24%"}}/><col/><col style={{width:112}}/><col style={{width:112}}/><col style={{width:100}}/><col style={{width:90}}/><col style={{width:90}}/><col style={{width:132}}/></colgroup>
            <thead className="border-b border-[#DCE2E7] bg-[#F4F6F8] text-xs font-semibold text-[#52616E]">
              <tr>
                <th scope="col" className="w-12 px-3 py-3"><input type="checkbox" aria-label="Pilih semua barang pada halaman ini" className="h-4 w-4 accent-[#216B57]" checked={allVisible} disabled={!ready||!selectable.length} onChange={e=>selectItems(selectable.map(p=>p.id),e.target.checked)}/></th>
                <th scope="col" className="px-3 py-3">Barang / Barcode</th>
                <th scope="col" className="px-3 py-3">Supplier</th>
                <th scope="col" className="px-3 py-3">Satuan order</th>
                <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">Harga beli <span className="block font-normal">Acuan HPP</span></th>
                <th scope="col" className="px-3 py-3 text-right">Stok</th>
                <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">Min / Max</th>
                <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">Qty terjual</th>
                <th scope="col" className="w-32 px-3 py-3">Qty order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E7]">
              {pageItems.map(p=>{
                const checked = activeSelected.includes(p.id);
                const suggestion = suggestions.get(p.id) ?? 0;
                const need=needs.get(p.id)??0;
                const factor=unitOptions(p).find(u=>u.unit===selectedUnit(p))?.factor??1;
                const qty = quantity(p.id);
                const sold=sales?(sales.values.has(p.sku)?sales.values.get(p.sku):0):null;
                const price=purchaseUnitPrice(p,selectedUnit(p));
                const bad = checked && (!Number.isSafeInteger(Number(qty)) || Number(qty)<=0);
                return <tr key={p.id} className={checked?'bg-[#EAF4EF]':'hover:bg-[#F7F9FA]'}>
                  <td className="px-3 py-2"><input type="checkbox" aria-label={'Pilih '+p.name} className="h-4 w-4 accent-[#216B57]" checked={checked} disabled={!ready||p.retail?.active===false} onChange={e=>selectItems([p.id],e.target.checked)}/></td>
                  <th scope="row" className="px-3 py-2 font-medium">{p.name}<span className="mt-0.5 block font-mono text-xs font-normal text-[#52616E]">{p.barcode}</span>{p.manualOrder&&<span className="block text-xs font-normal text-[#52616E]">Order manual{p.baseUnitOnly?' · satuan master saja':''}</span>}</th>
                  <td className="px-3 py-2 text-xs">{p.defaultSupplierId?(supplierNames.get(p.defaultSupplierId)??'—'):<select aria-label={'Supplier '+p.name} value={selectedSupplier(p)} onChange={e=>setChosenSuppliers(prev=>({...prev,[p.id]:e.target.value}))} className="min-h-10 w-full rounded-md border border-[#BCC8D1] bg-white px-2"><option value="">Pilih supplier</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}</td>
                  <td className="px-3 py-2 text-xs">{unitOptions(p).length>1?<select aria-label={'Satuan order '+p.name} value={selectedUnit(p)} onChange={e=>changeUnit(p,e.target.value)} className="min-h-10 w-full rounded-md border border-[#BCC8D1] bg-white px-2">{unitOptions(p).map(u=><option key={u.unit} value={u.unit}>{u.unit}{u.factor>1?' × '+u.factor:''}</option>)}</select>:p.unit}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums"><span className="font-medium">{price===null?'—':formatRupiah(price)}</span><span className="block text-xs text-[#52616E]">/ {selectedUnit(p)}</span></td>
                  <td className={'px-3 py-2 text-right font-semibold tabular-nums '+(p.stock<=p.minStock?'text-[#9B2C2C]':'')}>{fmt(p.stock)}<span className="block text-[10px] font-normal text-[#52616E]">{p.unit}</span>{p.retail&&<span className="block text-[10px] font-normal text-[#52616E]">Toko {p.retail.shop} · Gdg {p.retail.warehouse}</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmt(p.minStock)} / {fmt(p.maxStock)}<button type="button" aria-label={'Edit Min/Max '+p.name} disabled={!ready||!stockLimitCode(p.sku)||!stockLimitCode(p.unit)} onClick={()=>setEditingMinMax(p.sku)} className="mt-1 block w-full text-xs font-medium text-[#216B57] underline disabled:opacity-50">Edit</button></td>
                  <td className="px-3 py-2 text-right tabular-nums"><span aria-label={'Qty terjual '+p.name}>{sold==null?'—':fmt(sold)}</span><span className="block text-xs text-[#52616E]">{p.unit}</span></td>
                  <td className="px-3 py-2">
                    <input type="number" min={0} step={1} inputMode="numeric" aria-label={'Qty order '+p.name} aria-invalid={bad} value={qty} onChange={e=>{setChosenUnits(prev=>({...prev,[p.id]:selectedUnit(p)}));setQuantities(prev=>({...prev,[p.id]:e.target.value}));}} className={'min-h-10 catalog-qty rounded-md border bg-white px-2 text-right font-medium tabular-nums '+(bad?'border-red-600':'border-[#BCC8D1]')}/>
                    {(reservations.get(p.id)??0)>0&&<span className="mt-0.5 block text-xs text-amber-900">PO aktif: {fmt(reservations.get(p.id)??0)} {p.unit}</span>}
                    {need>0&&<span className="mt-0.5 block text-xs text-[#216B57]">Saran: {fmt(suggestion)} {selectedUnit(p)}{suggestion*factor!==need?' ('+fmt(suggestion*factor)+' '+p.unit+')':''}</span>}
                    {need>0&&suggestion*factor!==need&&suggestion>0&&<span className="block text-xs text-[#52616E]">{suggestion*factor>need?'lebih '+fmt(suggestion*factor-need)+' '+p.unit:'kurang '+fmt(need-suggestion*factor)+' '+p.unit}</span>}
                    {need>0&&suggestion===0&&<span className="block text-xs text-[#52616E]">Qty saran tidak dapat dihitung otomatis. Isi Qty manual.</span>}
                  </td>
                </tr>;
              })}
              {!filtered.length && <tr><td colSpan={9} className="px-4 py-10 text-center text-[#52616E]">{loading?'Memuat katalog MySQL...':'Tidak ada barang yang cocok.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE2E7] p-3">
          <span className="text-xs text-[#52616E]">{fmt(filtered.length)} dari {fmt(products.length)} barang · Centang barang yang ingin dipesan.</span>
          <div className="flex items-center gap-2 text-xs"><button type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)} className="min-h-11 px-2 disabled:opacity-50">Sebelumnya</button><span>{currentPage}/{pageCount}</span><button type="button" disabled={currentPage>=pageCount} onClick={()=>setPage(currentPage+1)} className="min-h-11 px-2 disabled:opacity-50">Berikutnya</button></div>
          <button type="button" disabled={!ready} onClick={()=>selectItems(filtered.filter(p=>(suggestions.get(p.id)??0)>0).map(p=>p.id),true)} className="min-h-11 px-2 text-sm font-medium text-[#216B57] hover:underline">Pilih rekomendasi</button>
        </div>
        <div className="catalog-actions sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-white p-3">
          {chosen.length>0?<div aria-live="polite" className="min-w-0 flex-1"><p className="text-sm font-semibold">{chosen.length} barang dipilih · {supplierCount} supplier</p><p className="text-xs text-[#52616E]">{missingSupplier?'Pilih supplier untuk barang yang belum memiliki supplier.':invalid?'Qty barang terpilih harus bilangan bulat lebih dari 0.':'Draft PO dipisahkan otomatis per supplier.'}</p>{missingTerms.length>0?<button type="button" disabled={!ready} onClick={()=>setTermPopup(true)} className="mt-1 inline-block text-xs font-medium text-amber-900 underline">Atur termin {missingTerms.length} supplier terlebih dahulu</button>:selectedSupplierRows.length===1?<p className="mt-1 text-xs text-[#52616E]">Termin: {termLabel(supplierTerm(supplierTerms,selectedSupplierRows[0].id))}</p>:selectedSupplierRows.length>1?<details className="mt-1 text-xs text-[#52616E]"><summary className="cursor-pointer">Termin {selectedSupplierRows.length} supplier sudah diatur</summary><div className="max-h-28 overflow-auto">{selectedSupplierRows.map(s=><p key={s.id}>{s.name}: {termLabel(supplierTerm(supplierTerms,s.id))}</p>)}</div></details>:null}{chosen.length>0&&!invalid&&Number.isSafeInteger(estimate)&&<p className="mt-1 text-sm">Estimasi: <strong className="tabular-nums">{formatRupiah(estimate)}</strong></p>}</div>:<span className="text-sm text-[#52616E]">Belum ada barang dipilih</span>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={clearSelection} disabled={!chosen.length} className="min-h-11 px-3 text-sm disabled:opacity-50">Batal pilih</button>
          <button type="button" disabled={!ready || !chosen.length || invalid} onClick={createDrafts} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-semibold text-white hover:bg-[#195344] disabled:opacity-50">Buat draft PO ({chosen.length})</button>
        </div>
      </div>
      </div>
      {termPopup&&<SupplierTermPopup suppliers={selectedSupplierRows} terms={supplierTerms} enabled={ready} onSave={onSaveTerm} onClose={()=>setTermPopup(false)} onContinue={()=>void createDrafts()}/>}
      {editingProduct&&<MinMaxEditor key={editingProduct.sku} row={{code:editingProduct.sku,name:editingProduct.name,barcode:editingProduct.barcode,unit:editingProduct.unit,min:editingProduct.minStock,max:editingProduct.maxStock,supplier:editingProduct.retail?.supplierName??null}} suggestion={{min:null,max:null}} enabled={ready} onClose={()=>setEditingMinMax(null)} onSaved={limits=>{if(limits.min===null||limits.max===null)return;onMinMaxSaved(limits);setEditingMinMax(null);}}/>}
    </section>
  );
}
