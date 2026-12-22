import {
  ClipboardCheck,
  FilePlus2,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {ModalSurface} from './ModalSurface';
import {RealizationDetails} from './RealizationView';
import type { POStatus, PurchaseOrder, DocumentHeader } from '../types/inventory';
import { orderTotals, formatDateID, formatDateTimeID, formatRupiah } from '../utils/format';
import { StatusBadge } from './StatusBadge';
import {quantityText} from '../utils/receivingUnits';
import {itemBaseUnit,orderBaseQuantity,baseToOrderQuantity} from '../utils/units';
import { canCancelOrder, isOpenReceipt } from '../utils/operations';
import {termLabel} from '../utils/supplierTerms';
import {SentOrderRevision} from './SentOrderRevision';
import {canReviseSentOrder,type OrderRevisionInput} from '../utils/orderRevision';
import { orderDocumentNumber, orderDocumentText } from '../utils/orderDocument';
import {OrderDocumentActions} from './OrderDocumentActions';
import {openPrintableDocument,receiptDocumentHtml} from '../utils/auxiliaryDocuments';

interface PurchaseOrderListProps {
  orders: PurchaseOrder[];
  documentHeader:DocumentHeader;
  selectedPOId: string | null;
  onSelectPO: (poId: string | null) => void;
  onOpenCreatePO: () => void;
  onSendDraftPO: (poId: string) => void;
  onEditDraft: (poId: string) => void;
  onCancelPO:(id:string,reason:string)=>void;
  onCorrectReceipt:(id:string,productId:string,qty:number,reason:string)=>void;
  onReviseSentOrder:(id:string,input:OrderRevisionInput)=>boolean;
  revisionEnabled:boolean;
  busy:boolean;
  onOpenFinance:(id:string)=>void;
  onStartReceiving: (poId: string) => void;
}

const STATUS_FILTERS: { id: 'all' | POStatus; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Menunggu Datang' },
  { id: 'discrepancy', label: 'Ada Selisih' },
  { id: 'partial', label: 'Sebagian' },
  { id: 'completed', label: 'Selesai' },
  { id: 'cancelled', label: 'Dibatalkan' },
];

export function PurchaseOrderList({
  orders,
  documentHeader,
  selectedPOId,
  onSelectPO,
  onOpenCreatePO,
  onSendDraftPO,
  onEditDraft,
  onCancelPO,
  onCorrectReceipt,
  onReviseSentOrder,
  revisionEnabled,
  busy,
  onOpenFinance,
  onStartReceiving,
}: PurchaseOrderListProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | POStatus>('all');
  const [search, setSearch] = useState('');
  const [notice,setNotice]=useState('');
  const [revisionId,setRevisionId]=useState<string|null>(null);
  const [cancelId,setCancelId]=useState<string|null>(null);
  const [cancelReason,setCancelReason]=useState('');
  const [cancelError,setCancelError]=useState('');

  const filtered = useMemo(() => {
    return orders.filter((po) => {
      if (statusFilter !== 'all' && po.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        po.poNumber.toLowerCase().includes(q) || orderDocumentNumber(po).toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [orders, statusFilter, search]);

  const activePO = orders.find((o) => o.id === selectedPOId) || null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#202D35]">
            Daftar Purchase Order
          </h1>
          <p className="mt-1 text-sm text-[#52616E]">
            Kelola pesanan barang ke supplier dari draft hingga selesai diterima gudang.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreatePO}
          className="btn-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#216B57] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#195344]"
        >
          <FilePlus2 className="h-4 w-4" />
          Buat PO Baru
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 rounded-lg border border-[#DCE2E7] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(f.id)}
                className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#216B57] text-white'
                    : 'bg-[#E9EEF1] text-[#52616E] hover:bg-[#DCE2E7] hover:text-[#202D35]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52616E]" />
          <input
            type="text"
            aria-label="Cari purchase order"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. PO, supplier, barang..."
            className="min-h-[40px] w-full rounded-md border border-[#BCC8D1] bg-[#F7F9FA] pl-9 pr-3 text-sm text-[#202D35] placeholder:text-[#687681] focus:border-[#216B57] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* PO Table / Cards */}
      <div className="overflow-hidden rounded-lg border border-[#DCE2E7] bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#202D35]">{orders.length === 0 ? 'Belum ada Purchase Order' : 'Tidak ada Purchase Order yang cocok'}</p>
            <p className="mt-1 text-xs text-[#52616E]">
              {orders.length === 0 ? 'Klik "Buat PO Baru" untuk mulai membuat pesanan ke supplier.' : 'Ubah filter status atau kata pencarian untuk melihat PO lain.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E9EEF1]">
            {filtered.map((po) => {
              const { total } = orderTotals(po);
              return (
                <div
                  key={po.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-[#F7F9FA] sm:flex-row sm:items-center"
                >
                  <button
                    type="button"
                    onClick={() => onSelectPO(po.id)}
                    className="flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-sm font-semibold text-[#202D35]">
                        {orderDocumentNumber(po)}
                      </span>
                      <StatusBadge status={po.status} />
                      <span className="text-xs text-[#52616E]">
                        • Dibuat {formatDateID(po.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#202D35]">{po.supplierName} <span className="text-xs font-normal text-[#52616E]">· {termLabel(po.paymentTermDays)}</span></p>
                    <p className="mt-0.5 text-xs text-[#52616E]">
                      {po.items.length} jenis barang • Estimasi tiba:{' '}
                      {formatDateID(po.expectedDate)}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-semibold tabular-nums text-[#202D35]">
                        {formatRupiah(total)}
                      </p>
                      <p className="text-[11px] text-[#52616E]">
                        {orderTotals(po).tax>0?'Termasuk pajak':'Tanpa pajak'}
                      </p>
                    </div>

                    {po.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => onEditDraft(po.id)}
                        className="btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#216B57] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#195344]"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Review draft
                      </button>
                    )}

                    {canReviseSentOrder(po)&&<button type="button" disabled={!revisionEnabled} onClick={()=>{onSelectPO(po.id);setRevisionId(po.id);}} className="min-h-10 rounded-md border border-[#BCC8D1] bg-white px-3 text-xs font-medium text-[#202D35] disabled:opacity-50">Koreksi PO</button>}
                    {isOpenReceipt(po) && !po.realizations?.length && (
                      <button
                        type="button"
                        onClick={() => onStartReceiving(po.id)}
                        className="btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#216B57]/30 bg-[#E3EFEA] px-3.5 py-2 text-xs font-semibold text-[#216B57] hover:bg-[#d8ece5]"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        Cek Gudang
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectPO(po.id)}
                      className="btn-press min-h-[40px] rounded-md border border-[#BCC8D1] bg-white px-3.5 py-2 text-xs font-medium text-[#202D35] hover:bg-[#E9EEF1]"
                    >
                      Detail
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* PO Detail Drawer / Modal */}
      {activePO && (
        <ModalSurface labelledBy="po-detail-title" drawer busy={busy} onClose={()=>{setNotice('');setRevisionId(null);setCancelId(null);setCancelReason('');setCancelError('');onSelectPO(null);}}>
          <div className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCE2E7] bg-[#F7F9FA] px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="po-detail-title" className="font-mono text-base font-semibold text-[#202D35]">
                    {orderDocumentNumber(activePO)}
                  </h2>
                  <StatusBadge status={activePO.status} />
                </div>
                <p className="mt-0.5 text-xs text-[#52616E]">{activePO.supplierName}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="min-h-10 rounded-md border px-2 text-xs" onClick={async()=>{try{await navigator.clipboard.writeText(orderDocumentText(activePO,documentHeader));setNotice('Ringkasan PO disalin.');}catch{setNotice('Tidak dapat menyalin otomatis. Gunakan dokumen cetak.');}}}>Salin ringkasan PO</button>
                <button
                  type="button"
                  onClick={() => {setNotice('');setRevisionId(null);setCancelId(null);setCancelReason('');setCancelError('');onSelectPO(null);}}
                  aria-label="Tutup detail"
                  className="flex h-10 w-10 items-center justify-center rounded-md text-[#52616E] hover:bg-[#DCE2E7]/60 hover:text-[#202D35]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 sm:p-5">
              {notice&&<p role="status" className="text-sm text-[#52616E]">{notice}</p>}
              <OrderDocumentActions key={JSON.stringify([activePO,documentHeader])} order={activePO} header={documentHeader} enabled={revisionEnabled&&!busy}/>
              {/* Info Grid */}
              <div className="grid grid-cols-2 gap-3 rounded-md bg-[#F7F9FA] p-4 text-xs">
                <div>
                  <span className="text-[#52616E]">Tanggal Dibuat</span>
                  <p className="mt-0.5 font-medium text-[#202D35]">
                    {formatDateTimeID(activePO.createdAt)}
                  </p>
                </div>
                <div>
                  <span className="text-[#52616E]">Estimasi Tiba</span>
                  <p className="mt-0.5 font-medium text-[#202D35]">
                    {formatDateID(activePO.expectedDate)}
                  </p>
                </div>
                <div><span className="text-[#52616E]">Termin pembayaran</span><p className="mt-0.5 font-medium">{termLabel(activePO.paymentTermDays)}</p></div>
                {activePO.notes && (
                  <div className="col-span-2 border-t border-[#DCE2E7] pt-2.5">
                    <span className="text-[#52616E]">Catatan PO</span>
                    <p className="mt-0.5 text-[#202D35]">{activePO.notes}</p>
                  </div>
                )}
              </div>

              {/* Warehouse Receiving Log if checked */}
              {activePO.receivingLog && (
                <div
                  className={`rounded-md border p-4 text-xs ${
                    activePO.receivingLog.hasDiscrepancy
                      ? 'border-[#F5D0A9] bg-[#FEF3E2] text-[#7C460C]'
                      : 'border-[#BFE3D4] bg-[#E6F4EE] text-[#175E47]'
                  }`}
                >
                  <p className="font-semibold">
                    Hasil Pengecekan Gudang ({formatDateTimeID(activePO.receivingLog.checkedAt)})
                  </p>
                  <p className="mt-1">
                    Pemeriksa: <strong>{activePO.receivingLog.checkedBy}</strong> • No. Surat Jalan:{' '}
                    <span className="font-mono font-semibold">
                      {activePO.receivingLog.deliveryNoteNo}
                    </span>
                  </p>
                  {activePO.receivingLog.summaryNote && (
                    <p className="mt-1.5">{activePO.receivingLog.summaryNote}</p>
                  )}
                </div>
              )}

              {activePO.cancelReason && <p className="text-sm text-[#52616E]">Alasan pembatalan: {activePO.cancelReason}</p>}
              {(activePO.receipts?.length||activePO.receivingLog)&&<div className="rounded-md border border-[#DCE2E7] p-3 space-y-2"><h3 className="text-sm font-semibold">Bukti penerimaan</h3>{(activePO.receipts?.length?activePO.receipts:activePO.receivingLog?[activePO.receivingLog]:[]).map((r,n)=><div key={n} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{r.deliveryNoteNo} · {formatDateTimeID(r.checkedAt)}</span><button type="button" disabled={busy||!revisionEnabled} className="settings-button" onClick={()=>{if(!openPrintableDocument(receiptDocumentHtml(activePO,r)))setNotice('Izinkan popup untuk mencetak bukti penerimaan.');}}>Cetak bukti penerimaan</button></div>)}</div>}
              {!!activePO.receipts?.length && <div className="rounded-md border border-[#DCE2E7] p-3 text-xs space-y-2"><h3 className="font-semibold">Riwayat penerimaan ({activePO.receipts.length})</h3>{activePO.receipts.map((r,i)=><p key={i}>{formatDateTimeID(r.checkedAt)} · {r.deliveryNoteNo} · {r.checkedBy}</p>)}</div>}
              {!!activePO.corrections?.length && <div className="rounded-md border p-3 text-xs space-y-2"><h3 className="font-semibold">Riwayat koreksi</h3>{activePO.corrections.map((r,i)=>{const item=activePO.items.find(x=>x.productId===r.productId);return <p key={i}>{item?.name??r.productId}: {item?quantityText(item,r.previous):r.previous} → {item?quantityText(item,r.qty):r.qty} · {r.reason} · {formatDateTimeID(r.at)}{r.checkedBy?' · '+r.checkedBy:''}</p>;})}</div>}
              {!!activePO.orderRevisions?.length&&<details className="rounded-md border border-[#DCE2E7] p-3 text-xs"><summary className="cursor-pointer font-semibold">Riwayat revisi supplier ({activePO.orderRevisions.length})</summary>{activePO.orderRevisions.map((r,n)=><div key={n} className="mt-3 border-t pt-2"><p>{formatDateTimeID(r.at)} · {r.reason}</p><p>{formatRupiah(r.before.total)} → {formatRupiah(r.after.total)}</p>{r.before.items.map(i=>{const after=r.after.items.find(x=>x.productId===i.productId);return <p key={i.productId} className="mt-1">{i.name}: {i.orderedQty} {i.unit} @ {formatRupiah(i.unitPrice)} → {after?after.orderedQty+' '+after.unit+' @ '+formatRupiah(after.unitPrice):'Kosong'}</p>;})}</div>)}</details>}
              {revisionId===activePO.id&&canReviseSentOrder(activePO)&&<SentOrderRevision key={activePO.id+':'+(activePO.orderRevisions?.length??0)} po={activePO} onSave={input=>onReviseSentOrder(activePO.id,input)} onClose={()=>setRevisionId(null)}/>}
              {/* Items List */}
              <div>
                <h3 className="mb-2.5 text-sm font-semibold text-[#202D35]">Rincian Barang PO</h3>
                {activePO.realizations?.map(r=><RealizationDetails key={r.id} order={activePO} r={r}/>)}
                <div className="divide-y divide-[#E9EEF1] rounded-md border border-[#DCE2E7]">
                  {activePO.items.map((item) => (
                    <div key={item.productId} className="p-3.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#202D35]">{item.name}</p>
                          <p className="mt-0.5 text-[#52616E]">
                            <span className="font-mono">{item.sku}</span> •{' '}
                            {formatRupiah(item.unitPrice)} / {item.unit}
                          </p>
                        </div>
                        <p className="font-semibold tabular-nums text-[#202D35]">
                          {formatRupiah(item.unitPrice * item.orderedQty)}
                        </p>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                        <span className="rounded-md bg-[#E9EEF1] px-2 py-0.5 font-medium text-[#202D35]">
                          Pesan: {item.orderedQty} {item.unit}
                        </span>
                        {item.receivedGoodQty !== undefined && (
                          <span className="rounded-md bg-[#E6F4EE] px-2 py-0.5 font-medium text-[#175E47]">
                            Diterima Baik: {quantityText(item,item.receivedGoodQty)}
                          </span>
                        )}
                        {(item.damagedQty ?? 0) > 0 && (
                          <span className="rounded-md bg-[#FDECEC] px-2 py-0.5 font-medium text-[#9B2C2C]">
                            Rusak/Cacat: {quantityText(item,item.damagedQty??0)}
                          </span>
                        )}
                      </div>
                      {(item.receivedGoodQty??0)>0 && activePO.status!=='cancelled' && <button type="button" className="mt-2 text-xs text-[#216B57] underline" onClick={()=>{const raw=window.prompt('Qty baik setelah koreksi ('+itemBaseUnit(item)+')',String(orderBaseQuantity(item,item.receivedGoodQty??0)));if(raw===null||!raw.trim())return;const reason=window.prompt('Alasan koreksi');if(reason?.trim()){try{onCorrectReceipt(activePO.id,item.productId,baseToOrderQuantity(item,Number(raw)),reason);}catch{setNotice('Qty koreksi harus bilangan bulat dalam satuan dasar.');}}}}>Koreksi qty diterima</button>}
                      {item.qcNote && (
                        <p className="mt-1.5 text-[11px] italic text-[#52616E]">
                          Catatan QC: {item.qcNote}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Totals */}
              {(() => {
                const { subtotal, discount, tax, total } = orderTotals(activePO);
                return (
                  <div className="space-y-1.5 rounded-md bg-[#F7F9FA] p-4 text-xs">
                    <div className="flex justify-between text-[#52616E]">
                      <span>Subtotal</span>
                      <span className="tabular-nums">{formatRupiah(subtotal)}</span>
                    </div>
                    {discount>0&&<div className="flex justify-between text-[#52616E]"><span>Diskon</span><span>{formatRupiah(discount)}</span></div>}
                    {tax>0 && (
                      <div className="flex justify-between text-[#52616E]">
                        <span>Pajak</span>
                        <span className="tabular-nums">{formatRupiah(tax)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[#DCE2E7] pt-2 text-sm font-semibold text-[#202D35]">
                      <span>Total PO</span>
                      <span className="tabular-nums">{formatRupiah(total)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DCE2E7] bg-[#F7F9FA] px-5 py-3.5">
              {activePO.items.some(i=>(i.receivedGoodQty??0)>0)&&<button type="button" className="min-h-11 rounded-md border px-3 text-sm" onClick={()=>onOpenFinance(activePO.id)}>Faktur supplier</button>}
              {canReviseSentOrder(activePO)&&revisionId!==activePO.id&&<button type="button" disabled={!revisionEnabled} onClick={()=>setRevisionId(activePO.id)} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm disabled:opacity-50">Koreksi PO</button>}
              {canCancelOrder(activePO)&&<button type="button" className="mr-auto min-h-11 rounded-md border border-red-300 px-3 text-sm text-red-800" onClick={()=>{setCancelId(activePO.id);setCancelReason('');setCancelError('');}}>Batalkan PO</button>}
              {activePO.status === 'draft' && (
                <button
                  type="button"
                  onClick={() => {
                    onSendDraftPO(activePO.id);
                  }}
                  className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#216B57] px-4 py-2 text-sm font-medium text-white hover:bg-[#195344]"
                >
                  <Send className="h-4 w-4" />
                  Tandai terkirim
                </button>
              )}
              {isOpenReceipt(activePO) && !activePO.realizations?.length && (
                <button
                  type="button"
                  onClick={() => {
                    setRevisionId(null);onStartReceiving(activePO.id);
                    onSelectPO(null);
                  }}
                  className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#216B57] px-4 py-2 text-sm font-medium text-white hover:bg-[#195344]"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  Cek Barang di Gudang
                </button>
              )}
            </div>
            {cancelId===activePO.id&&<form onSubmit={e=>{e.preventDefault();if(!cancelReason.trim()){setCancelError('Alasan pembatalan wajib diisi.');return;}onCancelPO(activePO.id,cancelReason.trim());setNotice('');setCancelId(null);setCancelReason('');setCancelError('');}} className="space-y-2 border-t border-[#DCE2E7] p-4">
              <label className="block text-xs font-medium text-[#9B2C2C]">Alasan pembatalan PO<textarea required maxLength={500} rows={2} value={cancelReason} onChange={e=>{setCancelReason(e.target.value);setCancelError('');}} className="warehouse-field mt-1"/></label>
              {cancelError&&<p role="alert" className="text-sm text-[#9B2C2C]">{cancelError}</p>}
              {!cancelReason.trim()&&<p role="status" className="text-xs text-[#7C460C]">Alasan pembatalan wajib diisi sebelum konfirmasi.</p>}
              <div className="flex flex-wrap gap-2"><button type="submit" disabled={!cancelReason.trim()} className="min-h-11 rounded-md bg-[#9B2C2C] px-4 text-sm font-medium text-white disabled:opacity-50">Konfirmasi batalkan PO</button><button type="button" onClick={()=>{setCancelId(null);setCancelError('');}} className="min-h-11 rounded-md border border-[#BCC8D1] px-4 text-sm">Batal</button></div>
            </form>}
          </div>
        </ModalSurface>
      )}
    </div>
  );
}
