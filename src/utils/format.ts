import type { POItem, POStatus } from '../types/inventory.ts';

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone:'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeID(isoDate: string): string {
  if (!isoDate) return '-';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone:'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function calcPOTotals(items: POItem[], includeTax: boolean, discount = 0, taxAmount?: number) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.orderedQty, 0);
  const tax = taxAmount ?? (includeTax ? Math.round(subtotal * 0.11) : 0);
  if (![subtotal,discount,tax].every(n=>Number.isSafeInteger(n)&&n>=0)||discount>subtotal||!Number.isSafeInteger(subtotal-discount+tax)) throw new Error('Nominal PO tidak valid.');
  return { subtotal, discount, tax, total:subtotal-discount+tax };
}
export function orderTotals(order: import('../types/inventory.ts').PurchaseOrder) {return calcPOTotals(order.items,order.includeTax,order.discount,order.taxAmount);}

export const PO_STATUS_META: Record<
  POStatus,
  { label: string; bg: string; text: string; dot: string; description: string }
> = {
  draft: {
    label: 'Draft',
    bg: 'bg-[#F0EFE9]',
    text: 'text-[#4C5650]',
    dot: 'bg-[#8A948E]',
    description: 'Belum dikirim ke supplier',
  },
  sent: {
    label: 'Menunggu Datang',
    bg: 'bg-[#E6F0F8]',
    text: 'text-[#1D4E78]',
    dot: 'bg-[#2E75B6]',
    description: 'Siap dicek saat tiba di gudang',
  },
  partial: {label:'Diterima sebagian',bg:'bg-[#FEF3E2]',text:'text-[#9A5B13]',dot:'bg-[#D9822B]',description:'Masih ada sisa pesanan'},
  cancelled: {label:'Dibatalkan',bg:'bg-[#E9EEF1]',text:'text-[#52616E]',dot:'bg-[#687681]',description:'PO dibatalkan'},
  completed: {
    label: 'Selesai & Sesuai',
    bg: 'bg-[#E6F4EE]',
    text: 'text-[#175E47]',
    dot: 'bg-[#1F8A65]',
    description: 'Semua barang sudah diperiksa dan diterima baik',
  },
  discrepancy: {
    label: 'Ada Selisih',
    bg: 'bg-[#FEF3E2]',
    text: 'text-[#9A5B13]',
    dot: 'bg-[#D9822B]',
    description: 'Jumlah kurang atau ada barang rusak',
  },
};
