import type { Product } from '../types/inventory';

export function normalizeStockLimits(product: Product): Product {
  const maxStock = Number.isSafeInteger(product.maxStock) && product.maxStock >= product.minStock
    ? product.maxStock
    : Math.max(product.minStock * 2, product.minStock + 1);
  return { ...product, maxStock };
}

export function getSuggestedOrder(product: Pick<Product, 'stock' | 'minStock' | 'maxStock'>): number {
  return product.stock <= product.minStock ? Math.max(0, product.maxStock - product.stock) : 0;
}

export function validStockLimits(minStock: number, maxStock: number): boolean {
  return Number.isSafeInteger(minStock) && Number.isSafeInteger(maxStock)
    && minStock >= 0 && maxStock >= minStock;
}
