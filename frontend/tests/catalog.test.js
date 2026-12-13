import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterAndSortProducts } from '../src/utils/catalog.js';

const SAMPLE_PRODUCTS = [
  { id: 1, name: 'Curls Barbell', price_paise: 1400, stock_qty: 5 },
  { id: 2, name: 'Filter Coffee Digital Voucher', price_paise: 200, stock_qty: 12 },
  { id: 3, name: 'Sold-Out Prototype Badge', price_paise: 100, stock_qty: 0 },
  { id: 4, name: 'Boxing Gloves', price_paise: 1800, stock_qty: 3 },
];

describe('catalog filtering and sorting', () => {
  it('filters by case-insensitive partial product name', () => {
    const result = filterAndSortProducts(SAMPLE_PRODUCTS, { searchQuery: '  barbell ' });
    assert.deepEqual(
      result.map((p) => p.id),
      [1]
    );

    const partial = filterAndSortProducts(SAMPLE_PRODUCTS, { searchQuery: 'glov' });
    assert.deepEqual(
      partial.map((p) => p.id),
      [4]
    );
  });

  it('filters out-of-stock items when inStockOnly is true', () => {
    const result = filterAndSortProducts(SAMPLE_PRODUCTS, { inStockOnly: true });
    assert.deepEqual(
      result.map((p) => p.id),
      [1, 2, 4]
    );
  });

  it('sorts prices low-to-high and high-to-low without mutating input', () => {
    const snapshotIds = SAMPLE_PRODUCTS.map((p) => p.id);

    const lowHigh = filterAndSortProducts(SAMPLE_PRODUCTS, { priceSort: 'low-to-high' });
    assert.deepEqual(
      lowHigh.map((p) => p.price_paise),
      [100, 200, 1400, 1800]
    );

    const highLow = filterAndSortProducts(SAMPLE_PRODUCTS, { priceSort: 'high-to-low' });
    assert.deepEqual(
      highLow.map((p) => p.price_paise),
      [1800, 1400, 200, 100]
    );

    assert.deepEqual(
      SAMPLE_PRODUCTS.map((p) => p.id),
      snapshotIds
    );
  });

  it('combines search, in-stock filter, and price sorting cleanly', () => {
    const result = filterAndSortProducts(SAMPLE_PRODUCTS, {
      searchQuery: 'o',
      inStockOnly: true,
      priceSort: 'low-to-high',
    });
    assert.deepEqual(
      result.map((p) => p.name),
      ['Filter Coffee Digital Voucher', 'Boxing Gloves']
    );
  });
});
