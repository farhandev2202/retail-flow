import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSuggestedOrder, normalizeStockLimits, validStockLimits } from '../src/utils/stock.ts';

test('reorder to max when stock is below or at min', () => {
  assert.equal(getSuggestedOrder({ stock: 6, minStock: 10, maxStock: 30 }), 24);
  assert.equal(getSuggestedOrder({ stock: 10, minStock: 10, maxStock: 30 }), 20);
  assert.equal(getSuggestedOrder({ stock: 0, minStock: 0, maxStock: 10 }), 10);
});
test('no reorder above min or at max', () => {
  assert.equal(getSuggestedOrder({ stock: 11, minStock: 10, maxStock: 30 }), 0);
  assert.equal(getSuggestedOrder({ stock: 31, minStock: 10, maxStock: 30 }), 0);
  assert.equal(getSuggestedOrder({ stock: 10, minStock: 10, maxStock: 10 }), 0);
});
test('existing stored stock, units and thresholds are preserved during migration', () => {
  const legacy = { id: 'p', sku: 'SKU', barcode: '001', name: 'Barang', category: 'Snack', unit: 'Dus (24 pcs)', buyPrice: 100, stock: 7, minStock: 10, defaultSupplierId: 's' };
  assert.deepEqual(normalizeStockLimits(legacy), { ...legacy, maxStock: 20 });
  assert.deepEqual(normalizeStockLimits({ ...legacy, maxStock: 42 }), { ...legacy, maxStock: 42 });
  assert.equal(normalizeStockLimits({ ...legacy, maxStock: 2 }).maxStock, 20);
});
test('limits must be non-negative safe integers and max >= min', () => {
  assert.equal(validStockLimits(0, 10), true);
  assert.equal(validStockLimits(10, 10), true);
  assert.equal(validStockLimits(10, 9), false);
  assert.equal(validStockLimits(-1, 10), false);
  assert.equal(validStockLimits(1.5, 10), false);
  assert.equal(validStockLimits(1, Infinity), false);
});
