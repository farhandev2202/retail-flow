import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  Package,
  Truck,
} from 'lucide-react';
import type { Product, PurchaseOrder, TabView } from '../types/inventory';
import { orderTotals, formatDateID, formatRupiah } from '../utils/format';
import { StatusBadge } from './StatusBadge';
import { openOrderIndex,indexedOpenQuantity,recommendedFromOpen } from '../utils/workflow';
import { canReceiveOrder, needsSupplierAttention, stockSummary } from '../utils/operations';

interface DashboardViewProps {
  companyName:string;
  branch:string;
  orders: PurchaseOrder[];
  products: Product[];
  onNavigate: (tab: TabView) => void;
  onOpenCreatePO: (prefillProductId?: string) => void;
  onStartReceiving: (poId: string) => void;
  onSelectPO: (poId: string) => void;
}

export function DashboardView({
  companyName,branch,
  orders,
  products,
  onNavigate,
  onOpenCreatePO,
  onStartReceiving,
  onSelectPO,
}: DashboardViewProps) {
  const summary = stockSummary(products,orders);
  const pendingArrival = orders.filter(canReceiveOrder);
  const discrepancyOrders = orders.filter(needsSupplierAttention);
  const completedOrders = orders.filter((o) => o.status === 'completed');
  const index=openOrderIndex(orders);
  const restockProducts = products.filter(p=>recommendedFromOpen(p,indexedOpenQuantity(p,index))>0);

  const [restockPage,setRestockPage]=useState(1);
  const pageSize=5;
  const pageCount=Math.max(1,Math.ceil(restockProducts.length/pageSize));
  const page=Math.min(restockPage,pageCount);
  const visibleRestock=restockProducts.slice((page-1)*pageSize,page*pageSize);

  const activePoValue = orders
    .filter((o) => o.status !== 'draft' && o.status !== 'cancelled')
    .reduce((sum, o) => sum + orderTotals(o).total, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#202D35]">
            Ringkasan Operasional
          </h1>
          <p className="mt-1 text-sm text-[#52616E]">
            {companyName}{branch?' · '+branch:''} · Pantau PO dan penerimaan barang.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('warehouse')}
            className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#BCC8D1] bg-white px-4 py-2.5 text-sm font-medium text-[#202D35] hover:bg-[#E9EEF1]"
          >
            <ClipboardCheck className="h-4 w-4 text-[#216B57]" />
            Cek Barang Gudang
            {pendingArrival.length > 0 && (
              <span className="rounded-full bg-[#E6F0F8] px-2 py-0.5 text-xs font-semibold text-[#1D4E78]">
                {pendingArrival.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onOpenCreatePO()}
            className="btn-press inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#216B57] px-4 py-2.5 text-sm font-medium text-white shadow-xs hover:bg-[#195344]"
          >
            <FilePlus2 className="h-4 w-4" />
            Buat PO Baru
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#DCE2E7] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52616E]">
              Menunggu Gudang
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#E6F0F8] text-[#1D4E78]">
              <Truck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-semibold tabular-nums text-[#202D35]">
            {pendingArrival.length}
          </p>
          <p className="mt-1 text-xs text-[#52616E]">PO siap dicek saat barang tiba</p>
        </div>

        <div className="rounded-lg border border-[#DCE2E7] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52616E]">
              Ada Selisih / Retur
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#FEF3E2] text-[#9A5B13]">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-semibold tabular-nums text-[#202D35]">
            {discrepancyOrders.length}
          </p>
          <p className="mt-1 text-xs text-[#52616E]">Perlu konfirmasi ke supplier</p>
        </div>

        <div className="rounded-lg border border-[#DCE2E7] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52616E]">
              Kebutuhan Restock
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#FDECEC] text-[#9B2C2C]">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-semibold tabular-nums text-[#202D35]">
            {restockProducts.length}
          </p>
          <p className="mt-1 text-xs text-[#52616E]">SKU perlu order setelah PO berjalan</p>
        </div>

        <div className="rounded-lg border border-[#DCE2E7] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52616E]">
              Total Nilai PO
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#E3EFEA] text-[#216B57]">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-[#202D35]">
            {formatRupiah(activePoValue)}
          </p>
          <p className="mt-1 text-xs text-[#52616E]">
            {completedOrders.length} PO selesai diterima
          </p>
        </div>
      </div>

      <section className="rounded-lg border border-[#DCE2E7] bg-white p-4"><h2 className="font-semibold">Analisis persediaan</h2><div className="mt-3 grid gap-4 sm:grid-cols-2"><div><p className="text-xs text-[#52616E]">Estimasi nilai persediaan</p><p className="text-xl font-semibold">{formatRupiah(summary.inventoryValue)}</p></div><div><p className="text-xs text-[#52616E]">Estimasi kebutuhan order</p><p className="text-xl font-semibold">{formatRupiah(summary.estimatedOrder)}</p></div></div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#DCE2E7] pt-3 text-sm sm:grid-cols-3 lg:grid-cols-6">{([['Stok habis',summary.counts.empty],['Stok ≤ Min',summary.counts.low],['Stok aman',summary.counts.safe],['Stok penuh',summary.counts.full],['Overstock',summary.counts.over],['Periksa master',summary.counts.invalid]] as const).map(([label,value])=><div key={label}><span className="text-xs text-[#52616E]">{label}</span><p className="font-semibold">{value}</p></div>)}</div></section>
      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Warehouse Queue */}
        <div className="rounded-lg border border-[#DCE2E7] bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E9EEF1] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[#202D35]">
                Antrean Barang Datang di Gudang
              </h2>
              <p className="text-xs text-[#52616E]">
                Klik &ldquo;Mulai Cek&rdquo; saat truk supplier tiba untuk mencocokkan jumlah &amp; kondisi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('warehouse')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#216B57] hover:underline"
            >
              Lihat semua <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {pendingArrival.length === 0 ? (
              <div className="rounded-md bg-[#F4F6F8] p-6 text-center">
                <p className="text-sm font-medium text-[#202D35]">
                  Tidak ada pengiriman yang menunggu
                </p>
                <p className="mt-1 text-xs text-[#52616E]">
                  Semua PO yang sudah dikirim telah diperiksa oleh tim gudang.
                </p>
              </div>
            ) : (
              pendingArrival.map((po) => {
                const totalItems = po.items.reduce((s, i) => s + i.orderedQty, 0);
                return (
                  <div
                    key={po.id}
                    className="flex flex-col justify-between gap-3 rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[#202D35]">
                          {po.poNumber}
                        </span>
                        <StatusBadge status={po.status} />
                      </div>
                      <p className="text-sm font-medium text-[#202D35]">{po.supplierName}</p>
                      <p className="text-xs text-[#52616E]">
                        {po.items.length} jenis barang ({totalItems} unit) • Estimasi tiba:{' '}
                        {formatDateID(po.expectedDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartReceiving(po.id)}
                      className="btn-press inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-md bg-[#216B57] px-4 py-2 text-sm font-medium text-white hover:bg-[#195344]"
                    >
                      <ClipboardCheck className="h-4 w-4" />
                      Mulai Cek
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Recent Discrepancy or Completed */}
          <div className="mt-6 border-t border-[#E9EEF1] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#202D35]">Riwayat PO Terbaru</h3>
              <button
                type="button"
                onClick={() => onNavigate('po')}
                className="text-xs font-medium text-[#216B57] hover:underline"
              >
                Kelola semua PO
              </button>
            </div>
            <div className="divide-y divide-[#E9EEF1]">
              {orders.slice(0, 4).map((po) => (
                <button
                  key={po.id}
                  type="button"
                  onClick={() => onSelectPO(po.id)}
                  className="flex w-full items-center justify-between py-2.5 text-left transition-colors hover:bg-[#F7F9FA] rounded-lg px-2 -mx-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#202D35]">
                        {po.poNumber}
                      </span>
                      <StatusBadge status={po.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-[#52616E]">{po.supplierName}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-[#202D35]">
                      {formatRupiah(orderTotals(po).total)}
                    </p>
                    <p className="text-[11px] text-[#52616E]">{formatDateID(po.createdAt)}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Low Stock Alerts */}
        <div className="min-w-0 self-start rounded-lg border border-[#DCE2E7] bg-white p-5 lg:col-span-5" aria-label="Barang Perlu Restock">
          <div className="flex items-center justify-between border-b border-[#E9EEF1] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[#202D35]">
                Barang Perlu Restock
              </h2>
              <p className="text-xs text-[#52616E]">
                Stok proyeksi setelah PO aktif masih di bawah Max.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('catalog')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#216B57] hover:underline"
            >
              Katalog <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {restockProducts.length === 0 ? (
              <div className="rounded-md bg-[#E3EFEA] p-5 text-center text-sm text-[#175E47]">
                Tidak ada saran pengisian stok.
              </div>
            ) : (
              visibleRestock.map((product) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#202D35]">{product.name}</p>
                    <p className="mt-0.5 text-xs text-[#52616E]">
                      <span className="font-mono">{product.sku}</span> • Sisa{' '}
                      <span className="font-semibold text-[#9B2C2C]">{product.stock}</span> / max{' '}
                      {product.maxStock} {product.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCreatePO(product.id)}
                    className="btn-press inline-flex min-h-[38px] shrink-0 items-center rounded-lg border border-[#216B57]/30 bg-[#E3EFEA] px-3 py-1.5 text-xs font-semibold text-[#216B57] hover:bg-[#d8ece5]"
                  >
                    + Pesan
                  </button>
                </div>
              ))
            )}
          </div>
          {restockProducts.length>0&&(
            <nav aria-label="Halaman barang restock" className="mt-4 border-t border-[#E9EEF1] pt-3">
              <p className="mb-2 text-xs text-[#52616E]" aria-live="polite">{(page-1)*pageSize+1}-{Math.min(page*pageSize,restockProducts.length)} dari {restockProducts.length.toLocaleString('id-ID')} barang</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="settings-button" disabled={page<=1} onClick={()=>setRestockPage(page-1)}>Sebelumnya</button>
                <span className="text-xs tabular-nums text-[#52616E]">Halaman {page} / {pageCount}</span>
                <button type="button" className="settings-button" disabled={page>=pageCount} onClick={()=>setRestockPage(page+1)}>Berikutnya</button>
              </div>
            </nav>
          )}

        </div>
      </div>
    </div>
  );
}
