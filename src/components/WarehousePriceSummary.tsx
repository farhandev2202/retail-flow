import {formatRupiah} from '../utils/format';
export function WarehousePriceSummary({totals,good,checked}:{totals:{subtotal:number;discount:number;tax:number;total:number};good?:number;checked?:number}){
 return <section className="rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-3" aria-label="Ringkasan harga PO">
  <h3 className="text-sm font-semibold">Referensi faktur supplier</h3>
  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
   <div><dt className="text-xs text-[#52616E]">Subtotal PO</dt><dd className="font-medium tabular-nums">{formatRupiah(totals.subtotal)}</dd></div>
   <div><dt className="text-xs text-[#52616E]">Diskon PO</dt><dd className="font-medium tabular-nums">{formatRupiah(totals.discount)}</dd></div>
   <div><dt className="text-xs text-[#52616E]">Pajak PO</dt><dd className="font-medium tabular-nums">{formatRupiah(totals.tax)}</dd></div>
   <div><dt className="text-xs text-[#52616E]">Total PO</dt><dd className="font-semibold tabular-nums text-[#216B57]">{formatRupiah(totals.total)}</dd></div>
  </dl>
  {good!==undefined&&<div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#DCE2E7] pt-2 text-sm"><span>Nilai barang baik: <strong className="tabular-nums text-[#175E47]">{formatRupiah(good)}</strong></span>{checked!==undefined&&<span>Nilai diperiksa (baik + rusak): <strong className="tabular-nums">{formatRupiah(checked)}</strong></span>}</div>}
  <p className="mt-2 text-xs text-[#52616E]">Harga berdasarkan PO, bukan faktur aktual. Nilai penerimaan sebelum diskon/pajak, dibulatkan per barang; cocokkan dengan dokumen supplier, terutama untuk penerimaan parsial.</p>
 </section>;
}
