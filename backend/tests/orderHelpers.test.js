import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RETURN_CANCEL_WINDOW_DAYS,
  computeReturnWindow,
  mergeOrderItems,
  resolveRefundSelections,
} from '../src/utils/orderHelpers.js';

describe('orderHelpers', () => {
  describe('computeReturnWindow', () => {
    it('allows returns/cancellations within 10 days and blocks past 10 days', () => {
      const now = Date.UTC(2026, 11, 15, 12, 0, 0);
      const dayMs = 24 * 60 * 60 * 1000;

      const fresh = computeReturnWindow(new Date(now - 2 * dayMs).toISOString(), now);
      assert.equal(fresh.days_since_purchase, 2);
      assert.equal(fresh.within_return_window, true);
      assert.equal(fresh.return_window_days, RETURN_CANCEL_WINDOW_DAYS);

      const boundary = computeReturnWindow(new Date(now - 10 * dayMs).toISOString(), now);
      assert.equal(boundary.days_since_purchase, 10);
      assert.equal(boundary.within_return_window, true);

      const expired = computeReturnWindow(new Date(now - 10 * dayMs - 1000).toISOString(), now);
      assert.equal(expired.within_return_window, false);

      const future = computeReturnWindow(new Date(now + 60_000).toISOString(), now);
      assert.equal(future.days_since_purchase, 0);
      assert.equal(future.within_return_window, true);
    });
  });

  describe('mergeOrderItems', () => {
    it('merges duplicate product IDs and sorts ascending by product_id', () => {
      const merged = mergeOrderItems([
        { product_id: 5, quantity: 1 },
        { product_id: 2, quantity: 3 },
        { product_id: 5, quantity: 2 },
      ]);
      assert.deepEqual(merged, [
        { product_id: 2, quantity: 3 },
        { product_id: 5, quantity: 3 },
      ]);
    });

    it('returns null on invalid product IDs or non-positive/fractional quantities', () => {
      assert.equal(mergeOrderItems(null), null);
      assert.equal(mergeOrderItems([{ product_id: 0, quantity: 1 }]), null);
      assert.equal(mergeOrderItems([{ product_id: 1, quantity: -2 }]), null);
      assert.equal(mergeOrderItems([{ product_id: 1, quantity: 1.5 }]), null);
      assert.equal(mergeOrderItems([{ product_id: 'abc', quantity: 1 }]), null);
    });
  });

  describe('resolveRefundSelections', () => {
    const sampleOrderItems = [
      { id: 10, product_id: 1, name: 'Boxing Gloves', quantity: 3, refunded_quantity: 1, unit_price_paise: 1800 },
      { id: 11, product_id: 2, name: 'Skipping Rope', quantity: 2, refunded_quantity: 2, unit_price_paise: 500 },
    ];

    it('defaults to all remaining refundable quantities when items is omitted', () => {
      const result = resolveRefundSelections(undefined, sampleOrderItems);
      assert.equal(result.error, undefined);
      assert.equal(result.selections.length, 1);
      assert.equal(result.selections[0].orderItem.id, 10);
      assert.equal(result.selections[0].quantity, 2);
    });

    it('aggregates duplicate selections and validates upper bounds', () => {
      const ok = resolveRefundSelections(
        [
          { order_item_id: 10, quantity: 1 },
          { order_item_id: 10, quantity: 1 },
        ],
        sampleOrderItems
      );
      assert.equal(ok.error, undefined);
      assert.equal(ok.selections[0].quantity, 2);

      const overLimit = resolveRefundSelections(
        [{ order_item_id: 10, quantity: 3 }],
        sampleOrderItems
      );
      assert.equal(overLimit.status, 409);
      assert.match(overLimit.error, /only 2 refundable remaining/);
    });

    it('rejects empty selection, foreign items, or already refunded items', () => {
      assert.equal(resolveRefundSelections([], sampleOrderItems).status, 400);
      assert.equal(resolveRefundSelections([{ order_item_id: 999, quantity: 1 }], sampleOrderItems).status, 400);
      assert.equal(resolveRefundSelections([{ order_item_id: 11, quantity: 1 }], sampleOrderItems).status, 409);
      assert.equal(resolveRefundSelections([{ order_item_id: 10, quantity: 0 }], sampleOrderItems).status, 400);
    });
  });
});
