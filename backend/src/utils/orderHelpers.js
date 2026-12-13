export const RETURN_CANCEL_WINDOW_DAYS = 10;
export const RETURN_CANCEL_WINDOW_MS = RETURN_CANCEL_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * Computes whether an order is still within the 10-day return/cancel window.
 */
export function computeReturnWindow(createdAt, nowMs = Date.now()) {
  const ageMs = Math.max(0, nowMs - new Date(createdAt).getTime());
  return {
    days_since_purchase: Math.floor(ageMs / (24 * 60 * 60 * 1000)),
    within_return_window: ageMs <= RETURN_CANCEL_WINDOW_MS,
    return_window_days: RETURN_CANCEL_WINDOW_DAYS,
  };
}

/**
 * Normalizes, validates, and merges duplicate product line items sorted by product_id.
 * Returns null if any item has a non-positive or non-integer product_id or quantity.
 */
export function mergeOrderItems(items) {
  if (!Array.isArray(items)) return null;
  const byProduct = new Map();
  for (const raw of items) {
    const productId = Number(raw?.product_id);
    const quantity = Number(raw?.quantity);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      return null;
    }
    byProduct.set(productId, (byProduct.get(productId) ?? 0) + quantity);
  }
  return Array.from(byProduct.entries())
    .map(([product_id, quantity]) => ({ product_id, quantity }))
    .sort((a, b) => a.product_id - b.product_id);
}

/**
 * Validates and resolves full or itemized partial refund selections against persisted order items.
 */
export function resolveRefundSelections(requestedItems, orderItems) {
  const byOrderItemId = new Map(orderItems.map((row) => [row.id, row]));
  const byProductId = new Map(orderItems.map((row) => [row.product_id, row]));

  if (requestedItems === undefined) {
    const allRemaining = orderItems
      .map((row) => ({
        orderItem: row,
        quantity: row.quantity - row.refunded_quantity,
      }))
      .filter((entry) => entry.quantity > 0);

    if (allRemaining.length === 0) {
      return { error: 'No refundable items remaining on this order', status: 400 };
    }
    return { selections: allRemaining };
  }

  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    return { error: 'Select at least one product to refund in items[]', status: 400 };
  }

  const aggregatedQtyByOrderItemId = new Map();

  for (const entry of requestedItems) {
    const hasOrderItemId = entry?.order_item_id !== undefined && entry?.order_item_id !== null;
    const orderItem = hasOrderItemId
      ? byOrderItemId.get(Number(entry.order_item_id))
      : byProductId.get(Number(entry?.product_id));

    if (!orderItem) {
      return { error: 'One or more selected items do not belong to this order', status: 400 };
    }

    const remaining = orderItem.quantity - orderItem.refunded_quantity;
    if (remaining <= 0) {
      return {
        error: `"${orderItem.name}" has already been fully refunded`,
        status: 409,
      };
    }

    const requestedQty =
      entry?.quantity === undefined || entry?.quantity === null
        ? remaining
        : Number(entry.quantity);

    if (!Number.isInteger(requestedQty) || requestedQty <= 0) {
      return {
        error: `Invalid refund quantity for "${orderItem.name}"`,
        status: 400,
      };
    }

    const nextTotal = (aggregatedQtyByOrderItemId.get(orderItem.id) ?? 0) + requestedQty;
    if (nextTotal > remaining) {
      return {
        error: `Cannot refund ${nextTotal} of "${orderItem.name}" (only ${remaining} refundable remaining)`,
        status: 409,
      };
    }

    aggregatedQtyByOrderItemId.set(orderItem.id, nextTotal);
  }

  const selections = Array.from(aggregatedQtyByOrderItemId.entries()).map(([id, quantity]) => ({
    orderItem: byOrderItemId.get(id),
    quantity,
  }));

  return { selections };
}
