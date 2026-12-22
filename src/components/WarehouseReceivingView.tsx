import { ArrowLeft, Barcode, CheckCircle2, Search } from 'lucide-react';
import { useState,useRef,useEffect } from 'react';
import type { SyntheticEvent } from 'react';
import { receivingUnits,receivingLine,scanUnit,quantityText,receivingBarcode,withLiveReceivingBarcode,incrementScanCheck } from '../utils/receivingUnits';
import { itemBaseUnit,itemFactor } from '../utils/units';
import { applyReceipt, canReceiveOrder, isOpenReceipt, remainingQuantity, remainingBaseQuantity } from '../utils/operations';
import { invoiceAvailable } from '../utils/supplierOperations';
import type { POItem, PurchaseOrder, Product } from '../types/inventory';
import { formatDateID,formatRupiah,orderTotals } from '../utils/format';
import {receiptReferenceAmount} from '../utils/receiptPrices';
import {WarehousePriceSummary} from './WarehousePriceSummary';
import { StatusBadge } from './StatusBadge';

interface WarehouseReceivingViewProps {
  products:Product[];
  orders: PurchaseOrder[];
  activeReceivingPOId: string | null;
  onSelectReceivingPO: (poId: string | null) => void;
  onOpenFinance?:(id:string)=>void;
  station?:boolean;
  onCompleteReceiving: (
    poId: string,
    checkedItems: POItem[],
    meta: { checkedBy: string; deliveryNoteNo: string; summaryNote: string }
  ) => void;
}

interface DraftCheckItem {
  goodQty: number;
  damagedQty: number;
  note: string;
  touched: boolean;
}

export function WarehouseReceivingView({
  products,
  orders,
  activeReceivingPOId,
  onSelectReceivingPO,
  onOpenFinance,
  station=false,
  onCompleteReceiving,
}: WarehouseReceivingViewProps) {
  const waitingPOs = orders.filter(canReceiveOrder);
  const activePO = waitingPOs.find((o) => o.id === activeReceivingPOId) || null;

  const masterById=new Map(products.map(p=>[p.id,p]));
  const pendingItems = (activePO?.items ?? []).filter(i=>remainingQuantity(i)>0).map(i=>withLiveReceivingBarcode(i,masterById.get(i.productId)));
  const [selectedUnits,setSelectedUnits]=useState<Record<string,string>>({});
  const [checks, setChecks] = useState<Record<string, DraftCheckItem>>(()=>Object.fromEntries(pendingItems.map(i=>[i.productId,{goodQty:0,damagedQty:0,note:'',touched:false}])));
  const checksRef=useRef(checks);
  const scanRef=useRef('');
  const scanField=useRef<HTMLInputElement>(null);
  const [scanInput, setScanInput] = useState('');
  const [scanMessage, setScanMessage] = useState<{text:string;ok:boolean}|null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [checkedBy, setCheckedBy] = useState('');
  const [deliveryNoteNo, setDeliveryNoteNo] = useState('');
  const [summaryNote, setSummaryNote] = useState('');
  const [queueSearch,setQueueSearch]=useState('');
  const [submitError,setSubmitError]=useState('');
  const [clampNotice,setClampNotice]=useState('');
  const [full,setFull]=useState(false);
  useEffect(()=>{const sync=()=>setFull(!!document.fullscreenElement);document.addEventListener('fullscreenchange',sync);return()=>{document.removeEventListener('fullscreenchange',sync);if(station&&document.fullscreenElement)void document.exitFullscreen().catch(()=>{});};},[station]);
  useEffect(()=>{if(activeReceivingPOId)scanField.current?.focus();},[activeReceivingPOId]);

  const handleScanSubmit = (e: SyntheticEvent) => {
    e.preventDefault();
    const raw=scanRef.current;
    if(!activePO||!raw.trim())return;
    scanRef.current='';
    try{
      const effective=Object.fromEntries(pendingItems.map(i=>{const c=checksRef.current[i.productId];const preferred=receivingUnits(i).find(u=>u.unit===(selectedUnits[i.productId]??i.unit));return [i.productId,preferred&&(!c||c.goodQty%preferred.factor===0&&c.damagedQty%preferred.factor===0)&&remainingBaseQuantity(i)>=preferred.factor?preferred.unit:itemBaseUnit(i)];}));
      const match=scanUnit(pendingItems,raw,effective);
      const item=pendingItems.find(i=>i.productId===match.productId)!;
      const c=checksRef.current[item.productId]??{goodQty:0,damagedQty:0,note:'',touched:false};
      const next=incrementScanCheck(item,c,match.factor);
      checksRef.current={...checksRef.current,[item.productId]:next};setChecks(checksRef.current);
      setHighlightedId(item.productId);
      setScanMessage({text:item.name+' +1 '+match.unit+' · '+(c.goodQty+match.factor)+' / '+remainingBaseQuantity(item)+' '+itemBaseUnit(item),ok:true});
    }catch(error){setScanMessage({text:error instanceof Error?error.message:'Scan gagal.',ok:false});}
    setScanInput('');scanField.current?.focus();
  };

  const updateItemCheck = (productId: string, patch: Partial<DraftCheckItem>) => {
    const prior=checksRef.current[productId]??{goodQty:0,damagedQty:0,note:'',touched:false};
    checksRef.current={...checksRef.current,[productId]:{...prior,...patch,touched:true}};
    setChecks(checksRef.current);
    setHighlightedId(productId);
    setScanMessage(null);
  };

  if (!activePO) {
    const query=queueSearch.trim().toLowerCase();
    const visible=waitingPOs.filter(o=>[o.poNumber,o.supplierName,...o.items.map(i=>i.name)].some(s=>s.toLowerCase().includes(query)));
    const unbilled=onOpenFinance?orders.filter(o=>!isOpenReceipt(o)&&o.items.some(i=>invoiceAvailable(o,i.productId)>0)):[];
    return <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">Penerimaan Gudang</h1><p className="mt-1 text-sm text-[#52616E]">Pilih PO saat barang tiba, lalu periksa jumlah dan kondisi barang.</p></div>
        <div className="flex gap-5 text-sm">
          <div><p className="text-xs text-[#52616E]">Menunggu / parsial</p><p className="text-xl font-semibold tabular-nums">{waitingPOs.length}</p></div>
          {onOpenFinance&&<div><p className="text-xs text-[#52616E]">Faktur belum lengkap</p><p className="text-xl font-semibold tabular-nums">{unbilled.length}</p></div>}
        </div>
      </div>
      <section className="rounded-lg border border-[#DCE2E7] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2E7] p-3">
          <h2 className="font-semibold">Antrean penerimaan <span className="text-sm font-normal text-[#52616E]">({visible.length})</span></h2>
          <div className="relative w-full sm:w-80"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52616E]" aria-hidden="true"/><input aria-label="Cari PO penerimaan" value={queueSearch} onChange={e=>setQueueSearch(e.target.value)} placeholder="Cari PO, supplier, barang..." className="warehouse-field pl-9"/></div>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Daftar PO menunggu penerimaan">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr><th scope="col" className="p-3">PO / Supplier</th><th scope="col" className="p-3">Estimasi tiba</th><th scope="col" className="p-3">Sisa barang</th><th scope="col" className="p-3">Status</th><th scope="col" className="p-3 text-right">Aksi</th></tr></thead>
            <tbody className="divide-y divide-[#DCE2E7]">
              {visible.map(po=><tr key={po.id}>
                <th scope="row" className="p-3 text-left font-medium"><p className="font-mono text-sm">{po.poNumber}</p><p className="mt-1 text-sm font-normal">{po.supplierName}</p>{po.notes&&<details className="mt-1 text-xs font-normal text-[#52616E]"><summary className="cursor-pointer">Catatan PO</summary><p className="mt-1 max-w-80 break-words">{po.notes}</p></details>}</th>
                <td className="p-3 whitespace-nowrap">{formatDateID(po.expectedDate)}</td>
                <td className="p-3 tabular-nums">{po.items.filter(i=>remainingQuantity(i)>0).length} jenis{station&&<span className="block text-xs text-[#52616E]">Total PO {formatRupiah(orderTotals(po).total)}</span>}</td>
                <td className="p-3"><StatusBadge status={po.status}/></td>
                <td className="p-3"><div className="flex flex-wrap justify-end gap-2">
                  {onOpenFinance&&po.items.some(i=>invoiceAvailable(po,i.productId)>0)&&<button type="button" className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm" onClick={()=>onOpenFinance(po.id)}>Input faktur</button>}
                  <button type="button" onClick={()=>onSelectReceivingPO(po.id)} className="btn-press min-h-11 rounded-md bg-[#216B57] px-3 text-sm font-medium text-white hover:bg-[#195344]">Mulai Pengecekan Ulang</button>
                </div></td>
              </tr>)}
              {visible.length===0&&<tr><td colSpan={5} className="p-8 text-center text-sm text-[#52616E]">{waitingPOs.length?'Tidak ada PO yang cocok.':'Tidak ada pengiriman yang menunggu penerimaan.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {onOpenFinance&&unbilled.length>0&&<section className="rounded-lg border border-[#DCE2E7] bg-white"><div className="border-b border-[#DCE2E7] p-3"><h2 className="font-semibold">Penerimaan selesai · faktur belum dicatat</h2></div><div className="divide-y divide-[#DCE2E7] px-3">{unbilled.map(o=><div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="text-sm font-medium">{o.poNumber}</p><p className="text-xs text-[#52616E]">{o.supplierName}</p></div><button type="button" className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm" onClick={()=>onOpenFinance(o.id)}>Input faktur</button></div>)}</div></section>}
    </section>;
  }


  // Active Receiving Checklist View
  const checkedCount = pendingItems.filter((i) => checks[i.productId]?.touched).length;
  const discrepancyItems = pendingItems.filter((i) => {
    const c = checks[i.productId];
    if (!c) return true;
    return c.goodQty !== remainingBaseQuantity(i) || c.damagedQty > 0;
  });

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    let updatedItems:POItem[];
    try { updatedItems = activePO.items.map((item) => {
      const c = checksRef.current[item.productId];
      return receivingLine(item,c?.goodQty??0,c?.damagedQty??0,c?.note??'');
    });
    applyReceipt(activePO,updatedItems,{checkedBy,deliveryNoteNo,summaryNote}); }
    catch(error){setSubmitError(error instanceof Error?error.message:'Penerimaan tidak valid.');return;}
    if (discrepancyItems.length && !window.confirm('Simpan penerimaan saat ini? Sisa pesanan tetap dapat diterima berikutnya.')) return;
    setFull(false);
    if(station&&document.fullscreenElement)void document.exitFullscreen().catch(()=>{});
    onCompleteReceiving(activePO.id, updatedItems, {
      checkedBy: checkedBy.trim() || 'Staf Gudang',
      deliveryNoteNo: deliveryNoteNo.trim() || '-',
      summaryNote: summaryNote.trim(),
    });
  };

  const focusedItem=pendingItems.find(i=>i.productId===highlightedId)??pendingItems[0];
  const focusedCheck=focusedItem?checks[focusedItem.productId]:undefined;
  const focusedRemaining=focusedItem?remainingBaseQuantity(focusedItem)-(focusedCheck?.goodQty??0)-(focusedCheck?.damagedQty??0):0;
  return <form onSubmit={handleConfirm} className={'space-y-4 '+(full?'warehouse-station-full':'')}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" aria-label="Kembali ke antrean" onClick={()=>onSelectReceivingPO(null)} className="min-h-11 w-11 shrink-0 rounded-md border border-[#BCC8D1] bg-white flex items-center justify-center"><ArrowLeft className="h-4 w-4"/></button>
        <div className="min-w-0"><h1 className="text-lg font-semibold">{activePO.poNumber}</h1><p className="break-words text-sm text-[#52616E]">{activePO.supplierName}</p></div>
      </div>
      <div className="min-w-40"><p className="text-sm tabular-nums"><strong>{checkedCount} / {pendingItems.length}</strong> jenis diperiksa</p><progress aria-label="Progress pemeriksaan" max={Math.max(1,pendingItems.length)} value={checkedCount} className="warehouse-progress mt-1 w-full"/></div>
    </div>
    <section className="rounded-lg border border-[#DCE2E7] bg-white">
      <div className="border-b border-[#DCE2E7] p-3 sm:p-4">
        <label htmlFor="warehouse-scan" className="font-semibold text-sm">Scan barcode / SKU</label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-44"><Barcode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#52616E]"/><input id="warehouse-scan" type="text" aria-label="Scan barcode atau SKU" ref={scanField} value={scanInput} onChange={e=>{scanRef.current=e.target.value;setScanInput(e.target.value);}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)handleScanSubmit(e);}} autoComplete="off" placeholder="Scan atau ketik barcode / SKU" className="warehouse-field pl-10"/></div>
          <button type="button" onClick={handleScanSubmit} className="btn-press min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white">Scan / Tambah</button>
        </div>
        <p role="status" className={'mt-2 min-h-6 break-words text-sm '+(scanMessage?scanMessage.ok?'text-[#175E47]':'text-[#9B2C2C]':'text-[#52616E]')}>{scanMessage?.text??'Scanner + Enter, atau isi Qty secara manual di tabel.'}</p>
      </div>
      {station&&<div className="warehouse-focus" data-tone={scanMessage&&!scanMessage.ok?'error':focusedCheck&&focusedRemaining===0&&focusedCheck.damagedQty===0?'complete':(focusedCheck?.damagedQty??0)>0?'damage':'ready'} aria-label="Fokus pemindaian">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="warehouse-focus-state">{scanMessage&&!scanMessage.ok?'SCAN DITOLAK':focusedCheck&&focusedRemaining===0&&focusedCheck.damagedQty===0?'JUMLAH SESUAI':(focusedCheck?.damagedQty??0)>0?'ADA BARANG RUSAK':scanMessage?.ok?'SCAN BERHASIL':'SIAP SCAN'}</p>
          <button type="button" onClick={()=>{if(full){setFull(false);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});}else{setFull(true);void document.documentElement.requestFullscreen?.().catch(()=>{});}scanField.current?.focus();}} className="min-h-11 rounded-md border border-current px-3 text-sm font-medium">{full?'Keluar layar penuh':'Layar penuh'}</button>
        </div>
        <h2 className="warehouse-focus-name">{focusedItem?.name??'Pindai barcode barang'}</h2>
        <p className="warehouse-focus-code">{focusedItem?(receivingBarcode(focusedItem)??focusedItem.sku)+' · '+itemBaseUnit(focusedItem):'Pilih barang atau gunakan input manual di tabel.'}</p>
        {focusedItem&&<div className="warehouse-focus-metrics">
          <div><span>Target cek</span><strong>{remainingBaseQuantity(focusedItem)}</strong></div>
          <div className="warehouse-metric-good"><span>Baik</span><strong>{focusedCheck?.goodQty??0}</strong></div>
          <div className="warehouse-metric-damage"><span>Rusak</span><strong>{focusedCheck?.damagedQty??0}</strong></div>
          <div className="warehouse-metric-left"><span>Kurang</span><strong>{focusedRemaining}</strong></div>
        </div>}
        {focusedItem&&<div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-base"><span>Harga PO: <strong>{formatRupiah(focusedItem.unitPrice)} / {focusedItem.unit}</strong></span><span>Nilai baik: <strong>{formatRupiah(receiptReferenceAmount(focusedItem,focusedCheck?.goodQty??0))}</strong></span><span>Nilai diperiksa: <strong>{formatRupiah(receiptReferenceAmount(focusedItem,(focusedCheck?.goodQty??0)+(focusedCheck?.damagedQty??0)))}</strong></span></div>}
        {scanMessage&&!scanMessage.ok&&<p role="alert" className="mt-3 text-lg font-semibold">{scanMessage.text}</p>}
        {full&&<button type="button" className="mt-3 min-h-11 rounded-md border border-current px-3 text-sm" onClick={()=>{document.getElementById('warehouse-inspection-table')?.scrollIntoView({block:'start'});}}>Daftar barang / input manual</button>}
      </div>}
      <div id="warehouse-inspection-table" className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
        <h2 className="font-semibold text-sm">Daftar pemeriksaan ({pendingItems.length} jenis)</h2>
        {station&&full?<button type="button" onClick={()=>{scanField.current?.focus();scanField.current?.scrollIntoView({block:'center'});}} className="min-h-10 rounded-md border px-3 text-sm">Kembali ke scan</button>:<p className="text-xs text-[#52616E]">Qty baik dan rusak tidak boleh melebihi sisa PO.</p>}
      </div>
      {clampNotice&&<p role="status" className="px-3 pb-2 text-sm text-[#7C460C]">{clampNotice}</p>}
      <div className="warehouse-table-scroll table-scroll relative border-t border-[#DCE2E7]" role="region" aria-label="Tabel pemeriksaan barang" tabIndex={0}>
        <table className="warehouse-table w-full border-collapse text-left text-sm">
          <thead className="bg-[#F4F6F8] text-xs text-[#52616E]"><tr><th scope="col">Barang / Barcode</th><th scope="col">{station?'Qty / harga PO':'Sisa PO'}</th><th scope="col">Satuan cek</th><th scope="col">Baik</th><th scope="col">Rusak</th><th scope="col">Catatan kondisi</th><th scope="col">Status / Aksi</th></tr></thead>
          <tbody className="divide-y divide-[#DCE2E7]">
          {pendingItems.map(item=>{
            const c=checks[item.productId]??{goodQty:0,damagedQty:0,note:'',touched:false};
            const remaining=remainingBaseQuantity(item),options=receivingUnits(item);
            const preferred=options.find(u=>u.unit===(selectedUnits[item.productId]??item.unit));
            const chosen=preferred&&c.goodQty%preferred.factor===0&&c.damagedQty%preferred.factor===0&&remaining>=preferred.factor?preferred:options.find(u=>u.factor===1)!;
            const factor=chosen.factor,missing=remaining-c.goodQty-c.damagedQty;
            const exact=missing===0&&c.damagedQty===0;
            const status=exact?'Sesuai':!c.touched?'Belum diperiksa':[missing>0?'Kurang '+missing+' '+itemBaseUnit(item):'',c.damagedQty>0?'Rusak '+c.damagedQty+' '+itemBaseUnit(item):''].filter(Boolean).join(' · ');
            const change=(key:'goodQty'|'damagedQty',raw:number)=>{
              const other=key==='goodQty'?c.damagedQty:c.goodQty;
              const maxRaw=Math.floor((remaining-other)/factor);
              const requested=Math.trunc(raw||0);
              const applied=Math.min(maxRaw,Math.max(0,requested));
              const label=key==='goodQty'?'Qty baik':'Qty rusak';
              if(requested>maxRaw)setClampNotice(item.name+': '+label+' dibatasi ke '+applied+' '+chosen.unit+' mengikuti sisa PO atau qty lainnya.');
              else if(requested<0)setClampNotice(item.name+': '+label+' tidak boleh negatif.');
              else setClampNotice('');
              updateItemCheck(item.productId,{[key]:applied*factor});
            };
            return <tr key={item.productId} id={'qc-item-'+item.productId} className={highlightedId===item.productId?'warehouse-highlight':''}>
              <th scope="row" className="font-medium">{item.name}<span className="block text-xs font-normal text-[#52616E]">{item.sku} · {receivingBarcode(item)??'Barcode belum tersedia'}</span>{options.some(u=>u.factor>1&&u.barcode)&&<details className="mt-1 text-xs font-normal text-[#52616E]"><summary className="cursor-pointer">Barcode kemasan</summary>{options.filter(u=>u.factor>1&&u.barcode).map(u=><p key={u.unit}>{u.unit}: {u.barcode}</p>)}</details>}</th>
              <td className="tabular-nums"><strong>{quantityText(item,remainingQuantity(item))}</strong>{itemFactor(item)>1&&<span className="block text-xs text-[#52616E]">{remaining} {itemBaseUnit(item)}</span>}{station&&<span className="mt-1 block text-xs text-[#52616E]">{formatRupiah(item.unitPrice)} / {item.unit}<br />PO {item.orderedQty} {item.unit}: {formatRupiah(item.unitPrice*item.orderedQty)}<br />Sisa: {formatRupiah(receiptReferenceAmount(item,remaining))}</span>}</td>
              <td><select aria-label={'Satuan pengecekan '+item.name} value={chosen.unit} onChange={e=>setSelectedUnits(prev=>({...prev,[item.productId]:e.target.value}))} className="warehouse-field">{options.map(u=><option key={u.unit} value={u.unit} disabled={c.goodQty%u.factor!==0||c.damagedQty%u.factor!==0||remaining<u.factor}>{u.unit}{u.factor>1?' × '+u.factor:''}</option>)}</select></td>
              <td><input type="number" aria-label={'Qty baik '+item.name} min={0} max={Math.floor((remaining-c.damagedQty)/factor)} step={1} value={c.goodQty/factor} onChange={e=>change('goodQty',Number(e.target.value))} className="warehouse-field text-right tabular-nums"/></td>
              <td><input type="number" aria-label={'Qty rusak '+item.name} min={0} max={Math.floor((remaining-c.goodQty)/factor)} step={1} value={c.damagedQty/factor} onChange={e=>change('damagedQty',Number(e.target.value))} className="warehouse-field text-right tabular-nums text-[#9B2C2C]"/></td>
              <td><input aria-label={'Catatan kondisi '+item.name} value={c.note} onChange={e=>updateItemCheck(item.productId,{note:e.target.value})} placeholder="Opsional" className="warehouse-field"/></td>
              <td><p className={'mb-1 text-xs font-medium '+(exact?'text-[#175E47]':c.touched?'text-[#7C460C]':'text-[#52616E]')}>{status}</p><button type="button" onClick={()=>updateItemCheck(item.productId,{goodQty:remaining,damagedQty:0})} className="min-h-10 rounded-md border border-[#BCC8D1] bg-white px-2 text-xs font-medium text-[#216B57]">{exact?'Sesuai':'Tandai sesuai'}</button></td>
            </tr>;
          })}
          </tbody>
        </table>
      </div>
    </section>
    <section className="rounded-lg border border-[#DCE2E7] bg-white p-3 sm:p-4">
      <h2 className="font-semibold">Konfirmasi penerimaan</h2>
      {station&&<div className="mt-3"><WarehousePriceSummary totals={orderTotals(activePO)} good={pendingItems.reduce((sum,i)=>sum+receiptReferenceAmount(i,checks[i.productId]?.goodQty??0),0)} checked={pendingItems.reduce((sum,i)=>sum+receiptReferenceAmount(i,(checks[i.productId]?.goodQty??0)+(checks[i.productId]?.damagedQty??0)),0)}/></div>}
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span><strong>{pendingItems.length-discrepancyItems.length}</strong> jenis sesuai</span>
        <span><strong>{pendingItems.filter(i=>(checks[i.productId]?.damagedQty??0)>0).length}</strong> jenis rusak</span>
        <span><strong>{pendingItems.filter(i=>{const c=checks[i.productId];return (c?.goodQty??0)+(c?.damagedQty??0)<remainingBaseQuantity(i);}).length}</strong> jenis masih kurang</span>
      </div>
      <p className="mt-2 text-xs text-[#52616E]">Sisa barang dapat diterima berikutnya. Stok MySQL tidak diubah; catat penerimaan pada sistem retail resmi.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs font-medium text-[#52616E]">Nama petugas<input aria-label="Nama petugas pemeriksa" required value={checkedBy} onChange={e=>setCheckedBy(e.target.value)} className="warehouse-field mt-1"/></label>
        <label className="text-xs font-medium text-[#52616E]">Nomor surat jalan<input aria-label="Nomor surat jalan supplier" required value={deliveryNoteNo} onChange={e=>setDeliveryNoteNo(e.target.value)} placeholder="Nomor surat jalan" className="warehouse-field mt-1"/></label>
        <label className="text-xs font-medium text-[#52616E] sm:col-span-2 lg:col-span-1">Catatan pemeriksaan<input aria-label="Ringkasan pemeriksaan" value={summaryNote} onChange={e=>setSummaryNote(e.target.value)} placeholder="Opsional" className="warehouse-field mt-1"/></label>
      </div>
      <p className="mt-2 text-xs text-[#52616E]">Nama petugas dan nomor surat jalan wajib diisi.</p>
      {submitError&&<p role="alert" className="mt-2 text-sm text-[#9B2C2C]">{submitError}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[#DCE2E7] pt-3">
        <button type="button" onClick={()=>onSelectReceivingPO(null)} className="min-h-11 rounded-md px-4 text-sm text-[#52616E]">Batal</button>
        <button type="submit" disabled={!pendingItems.some(i=>{const c=checks[i.productId];return c&&(c.goodQty+c.damagedQty)>0;})||!checkedBy.trim()||!deliveryNoteNo.trim()} className="btn-press inline-flex min-h-11 items-center gap-2 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4"/>Sahkan Penerimaan</button>
      </div>
    </section>
  </form>;
}
