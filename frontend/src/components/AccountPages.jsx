import { useState } from 'react';
import { downloadOrderInvoice, formatINR, formatIST } from '../utils/format.js';

export function ProfileView({ apiBase, authToken, currentUser, onUserUpdated, setBanner }) {
  const [name, setName] = useState(currentUser.name || '');
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ name, phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update profile');
      onUserUpdated(data.user);
      setBanner({ type: 'success', text: data.message || 'Profile updated.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel account-panel">
      <h2>My Profile</h2>
      <p className="auth-subtitle">
        Member since {formatIST(currentUser.created_at)} · Role: <strong>{currentUser.role}</strong>
      </p>
      <form onSubmit={handleSave}>
        <label>
          Email Address
          <input type="email" value={currentUser.email} disabled />
        </label>
        <label>
          Full Name
          <input
            type="text"
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label>
          WhatsApp / Phone Number (used to pre-fill checkout)
          <input
            type="tel"
            placeholder="e.g. 9198XXXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <button type="submit" className="primary-btn" disabled={busy}>
          {busy ? 'Saving...' : 'Save Profile'}
        </button>
      </form>
    </section>
  );
}

export function AddressView({ apiBase, authToken, currentUser, onUserUpdated, setBanner }) {
  const hasSavedAddress = Boolean(currentUser.address_line1);
  const [editing, setEditing] = useState(!hasSavedAddress);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    address_line1: currentUser.address_line1 || '',
    address_line2: currentUser.address_line2 || '',
    city: currentUser.city || '',
    state: currentUser.state || '',
    postal_code: currentUser.postal_code || '',
    country: currentUser.country || 'India',
  });

  const startEdit = () => {
    setDraft({
      address_line1: currentUser.address_line1 || '',
      address_line2: currentUser.address_line2 || '',
      city: currentUser.city || '',
      state: currentUser.state || '',
      postal_code: currentUser.postal_code || '',
      country: currentUser.country || 'India',
    });
    setEditing(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/address`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save address');
      onUserUpdated(data.user);
      setEditing(false);
      setBanner({ type: 'success', text: data.message || 'Address saved.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel account-panel">
      <div className="admin-header">
        <h2>Shipping Address</h2>
        {hasSavedAddress && !editing && (
          <button type="button" className="secondary-btn" onClick={startEdit}>
            Edit Address
          </button>
        )}
      </div>

      {!editing && hasSavedAddress ? (
        <div className="admin-subcard">
          <p>
            <strong>{currentUser.name}</strong>
          </p>
          <p>{currentUser.address_line1}</p>
          {currentUser.address_line2 && <p>{currentUser.address_line2}</p>}
          <p>
            {currentUser.city}, {currentUser.state} — {currentUser.postal_code}
          </p>
          <p>{currentUser.country || 'India'}</p>
        </div>
      ) : (
        <form onSubmit={handleSave}>
          <label>
            Address Line 1
            <input
              value={draft.address_line1}
              onChange={(e) => setDraft({ ...draft, address_line1: e.target.value })}
              placeholder="House / Flat No., Street"
              required
            />
          </label>
          <label>
            Address Line 2 (Optional)
            <input
              value={draft.address_line2}
              onChange={(e) => setDraft({ ...draft, address_line2: e.target.value })}
              placeholder="Landmark, Area"
            />
          </label>
          <div className="admin-form-grid">
            <label>
              City
              <input
                value={draft.city}
                onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                required
              />
            </label>
            <label>
              State
              <input
                value={draft.state}
                onChange={(e) => setDraft({ ...draft, state: e.target.value })}
                required
              />
            </label>
            <label>
              Postal / PIN Code
              <input
                value={draft.postal_code}
                onChange={(e) => setDraft({ ...draft, postal_code: e.target.value })}
                required
              />
            </label>
            <label>
              Country
              <input
                value={draft.country}
                onChange={(e) => setDraft({ ...draft, country: e.target.value })}
                required
              />
            </label>
          </div>
          <div className="account-actions-row">
            <button type="submit" className="primary-btn" disabled={busy}>
              {busy ? 'Saving...' : 'Save Address'}
            </button>
            {hasSavedAddress && (
              <button type="button" className="small-btn" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

export function OrdersView({
  apiBase,
  myOrders,
  onOrdersRefresh,
  onProductsChanged,
  setBanner,
  initialSubTab = 'orders',
  initialOrderNumber = '',
  lastPurchasedOrder = '',
}) {
  const [subTab, setSubTab] = useState(initialSubTab); // 'orders' | 'return' | 'refunds'
  const [lookupOrderNum, setLookupOrderNum] = useState(initialOrderNumber);
  const [extraOrder, setExtraOrder] = useState(null);
  const [selectedOrderNum, setSelectedOrderNum] = useState(initialOrderNumber);
  const [refundSelection, setRefundSelection] = useState({});
  const [refundReason, setRefundReason] = useState('Customer requested return');
  const [proofFile, setProofFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const allOrders =
    extraOrder && !myOrders.some((o) => o.order_number === extraOrder.order_number)
      ? [extraOrder, ...myOrders]
      : myOrders;

  const returnableOrders = allOrders.filter(
    (o) =>
      o.status === 'CREATED' ||
      o.status === 'PAID' ||
      o.status === 'PARTIALLY_REFUNDED'
  );

  const activeReturnOrder =
    returnableOrders.find((o) => o.order_number === selectedOrderNum) ||
    returnableOrders[0] ||
    null;

  const allRefunds = allOrders.flatMap((o) =>
    (o.refunds || []).map((r) => ({ ...r, order_number: o.order_number }))
  );

  const selectOrderForReturn = (order) => {
    setSelectedOrderNum(order.order_number);
    const refundable = (order.items || []).filter((i) => i.refundable_quantity > 0);
    if (refundable.length === 1) {
      setRefundSelection({ [refundable[0].order_item_id]: refundable[0].refundable_quantity });
    } else {
      setRefundSelection({});
    }
    setSubTab('return');
  };

  const handleLookup = async (e) => {
    e.preventDefault();
    if (!lookupOrderNum.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/orders/${lookupOrderNum.trim()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found');
      setExtraOrder(data.order);
      setSelectedOrderNum(data.order.order_number);
      const refundable = (data.order.items || []).filter((i) => i.refundable_quantity > 0);
      if (refundable.length === 1) {
        setRefundSelection({ [refundable[0].order_item_id]: refundable[0].refundable_quantity });
      } else {
        setRefundSelection({});
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async (orderNumber) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`${apiBase}/api/orders/${orderNumber}/cancel`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancel failed');
      setBanner({ type: 'warn', text: `Order ${orderNumber} cancelled and stock restored.` });
      await Promise.all([onOrdersRefresh(), onProductsChanged()]);
      if (extraOrder?.order_number === orderNumber) {
        const refreshed = await fetch(`${apiBase}/api/orders/${orderNumber}`).then((r) => r.json());
        if (refreshed.order) setExtraOrder(refreshed.order);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const refundableItems = (activeReturnOrder?.items || []).filter(
    (item) => item.refundable_quantity > 0
  );

  const selectedRefundItems = (activeReturnOrder?.items || [])
    .filter((item) => {
      const qty = refundSelection[item.order_item_id] || 0;
      return item.refundable_quantity > 0 && qty > 0;
    })
    .map((item) => ({
      order_item_id: item.order_item_id,
      product_id: item.product_id,
      quantity: Math.min(refundSelection[item.order_item_id], item.refundable_quantity),
      unit_price_paise: item.unit_price_paise,
    }));

  const selectedRefundPaise = selectedRefundItems.reduce(
    (sum, item) => sum + item.quantity * item.unit_price_paise,
    0
  );

  const toggleRefundItem = (item) => {
    setRefundSelection((prev) => {
      const next = { ...prev };
      if (next[item.order_item_id]) delete next[item.order_item_id];
      else next[item.order_item_id] = item.refundable_quantity;
      return next;
    });
  };

  const updateRefundItemQty = (item, rawQty) => {
    const parsed = Number(rawQty);
    if (!Number.isInteger(parsed)) return;
    setRefundSelection((prev) => ({
      ...prev,
      [item.order_item_id]: Math.max(1, Math.min(item.refundable_quantity, parsed)),
    }));
  };

  const selectAllRefundable = () => {
    const next = {};
    for (const item of refundableItems) {
      next[item.order_item_id] = item.refundable_quantity;
    }
    setRefundSelection(next);
  };

  const handleReturnRefund = async (e) => {
    e.preventDefault();
    if (!activeReturnOrder || selectedRefundItems.length === 0) return;
    setBusy(true);
    setBanner(null);

    try {
      let evidence_url = null;
      if (proofFile) {
        const formData = new FormData();
        formData.append('image', proofFile);
        const upRes = await fetch(`${apiBase}/api/upload`, {
          method: 'POST',
          body: formData,
        });
        const upData = await upRes.json();
        if (!upRes.ok) throw new Error(upData.error || 'Image upload failed');
        evidence_url = upData.url;
      }

      const refRes = await fetch(`${apiBase}/api/orders/${activeReturnOrder.order_number}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: refundReason,
          evidence_url,
          items: selectedRefundItems.map(({ order_item_id, product_id, quantity }) => ({
            order_item_id,
            product_id,
            quantity,
          })),
        }),
      });
      const refData = await refRes.json();
      if (!refRes.ok) throw new Error(refData.error || 'Return/refund failed');

      setBanner({
        type: 'success',
        text: `Refund ${refData.refund.razorpay_refund_id} (${formatINR(refData.refund.amount_paise)}) processed! Status: ${refData.order_status}.`,
      });
      setProofFile(null);
      setRefundSelection({});
      await Promise.all([onOrdersRefresh(), onProductsChanged()]);
      if (extraOrder?.order_number === activeReturnOrder.order_number) {
        const refreshed = await fetch(`${apiBase}/api/orders/${activeReturnOrder.order_number}`).then(
          (r) => r.json()
        );
        if (refreshed.order) setExtraOrder(refreshed.order);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadInvoice = async (orderNumber) => {
    setBusy(true);
    try {
      const result = await downloadOrderInvoice(apiBase, orderNumber);
      setBanner({
        type: 'success',
        text: `Downloaded ${result?.location || `invoice-${orderNumber}.pdf`}`,
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <div className="admin-header">
        <h2>My Orders & Returns</h2>
        <button type="button" className="small-btn" onClick={onOrdersRefresh} disabled={busy}>
          Refresh
        </button>
      </div>

      {lastPurchasedOrder && (
        <div className="purchase-confirm-card">
          <div>
            <strong>Purchase Successful!</strong> Order <strong>{lastPurchasedOrder}</strong> is
            confirmed.
          </div>
          <button
            type="button"
            className="small-btn invoice-btn"
            disabled={busy}
            onClick={() => handleDownloadInvoice(lastPurchasedOrder)}
          >
            Download Invoice (PDF)
          </button>
        </div>
      )}

      <div className="admin-section-tabs" role="tablist" aria-label="Orders sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'orders'}
          className={`admin-section-btn ${subTab === 'orders' ? 'active' : ''}`}
          onClick={() => setSubTab('orders')}
        >
          Orders ({allOrders.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'return'}
          className={`admin-section-btn ${subTab === 'return' ? 'active' : ''}`}
          onClick={() => setSubTab('return')}
        >
          Return / Cancel Products ({returnableOrders.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'refunds'}
          className={`admin-section-btn ${subTab === 'refunds' ? 'active' : ''}`}
          onClick={() => setSubTab('refunds')}
        >
          Refunds ({allRefunds.length})
        </button>
      </div>

      <form className="search-row" onSubmit={handleLookup}>
        <input
          placeholder="Lookup another order by Order # (e.g. ORD-...)"
          value={lookupOrderNum}
          onChange={(e) => setLookupOrderNum(e.target.value)}
        />
        <button type="submit" disabled={busy}>
          Lookup
        </button>
      </form>

      {subTab === 'orders' && (
        <div className="orders-stack">
          {allOrders.length === 0 ? (
            <p className="refund-item-meta">You have not placed any orders yet.</p>
          ) : (
            allOrders.map((o) => {
              const isActionable =
                o.status === 'CREATED' || o.status === 'PAID' || o.status === 'PARTIALLY_REFUNDED';
              return (
                <div key={o.order_number} className="order-card">
                  <div className="admin-header">
                    <div>
                      <strong>{o.order_number}</strong> ·{' '}
                      <span className={`status ${o.status}`}>{o.status}</span>
                    </div>
                    <span className="refund-item-meta">
                      {formatIST(o.created_at)} ({o.days_since_purchase}d ago)
                    </span>
                  </div>
                  <p>
                    <strong>Total:</strong> {formatINR(o.total_paise)}
                    {o.refunded_paise > 0 && ` | Refunded: ${formatINR(o.refunded_paise)}`}
                  </p>
                  <ul>
                    {o.items?.map((item) => (
                      <li key={item.order_item_id}>
                        {item.name} × {item.quantity} ({formatINR(item.unit_price_paise * item.quantity)})
                        {item.refunded_quantity > 0 && ` — ${item.refunded_quantity} refunded`}
                      </li>
                    ))}
                  </ul>
                  <div className="account-actions-row">
                    {(o.status === 'PAID' ||
                      o.status === 'PARTIALLY_REFUNDED' ||
                      o.status === 'REFUNDED') && (
                      <button
                        type="button"
                        className="small-btn invoice-btn"
                        disabled={busy}
                        onClick={() => handleDownloadInvoice(o.order_number)}
                      >
                        Download Invoice (PDF)
                      </button>
                    )}
                    {isActionable &&
                      (o.within_return_window ? (
                        <button
                          type="button"
                          className="small-btn"
                          onClick={() => selectOrderForReturn(o)}
                        >
                          {o.status === 'CREATED' ? 'Cancel Order' : 'Return / Refund Products'}
                        </button>
                      ) : (
                        <span className="window-expired-note">
                          Purchased {o.days_since_purchase} days ago — 10-day return/cancel window expired
                        </span>
                      ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'return' && (
        <div className="orders-stack">
          {returnableOrders.length === 0 ? (
            <p className="refund-item-meta">No orders currently eligible for cancellation or return.</p>
          ) : (
            <>
              {returnableOrders.length > 1 && (
                <div className="my-orders-bar">
                  <span className="refund-item-meta">Select an order:</span>
                  <div className="my-orders-chips">
                    {returnableOrders.map((o) => (
                      <button
                        key={o.order_number}
                        type="button"
                        className={`small-btn ${
                          activeReturnOrder?.order_number === o.order_number ? 'active-chip' : ''
                        }`}
                        onClick={() => selectOrderForReturn(o)}
                      >
                        {o.order_number} · {formatINR(o.total_paise)} ({o.status})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeReturnOrder && (
                <div className="order-card">
                  <p>
                    <strong>Order:</strong> {activeReturnOrder.order_number} |{' '}
                    <span className={`status ${activeReturnOrder.status}`}>
                      {activeReturnOrder.status}
                    </span>{' '}
                    | <strong>Placed:</strong> {formatIST(activeReturnOrder.created_at)} (
                    {activeReturnOrder.days_since_purchase} days ago)
                  </p>

                  {!activeReturnOrder.within_return_window ? (
                    <div className="auth-inline-error" role="alert">
                      This order was purchased {activeReturnOrder.days_since_purchase} days ago. Orders
                      older than {activeReturnOrder.return_window_days} days cannot be cancelled or
                      returned.
                    </div>
                  ) : activeReturnOrder.status === 'CREATED' ? (
                    <div className="refund-form">
                      <p className="refund-item-meta">
                        Payment not completed yet. You can cancel this order within 10 days of purchase
                        to release reserved stock.
                      </p>
                      <button
                        type="button"
                        className="danger-btn"
                        disabled={busy}
                        onClick={() => handleCancelOrder(activeReturnOrder.order_number)}
                      >
                        {busy ? 'Cancelling...' : 'Cancel Order & Release Stock'}
                      </button>
                    </div>
                  ) : (
                    <form className="refund-form" onSubmit={handleReturnRefund}>
                      <div className="refund-items-header">
                        <h3>Select Products to Return / Refund</h3>
                        {refundableItems.length > 1 && (
                          <div className="refund-select-actions">
                            <button type="button" className="link-btn" onClick={selectAllRefundable}>
                              Select all
                            </button>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => setRefundSelection({})}
                            >
                              Clear
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="refund-items-list">
                        {activeReturnOrder.items?.map((item) => {
                          const isRefundable = item.refundable_quantity > 0;
                          const selectedQty = refundSelection[item.order_item_id] || 0;
                          const isChecked = isRefundable && selectedQty > 0;
                          return (
                            <div
                              key={item.order_item_id}
                              className={`refund-item-row ${isChecked ? 'checked' : ''} ${
                                !isRefundable ? 'already-refunded' : ''
                              }`}
                            >
                              <label className="refund-item-label">
                                <input
                                  type="checkbox"
                                  disabled={!isRefundable || busy}
                                  checked={isChecked}
                                  onChange={() => toggleRefundItem(item)}
                                />
                                <div className="refund-item-info">
                                  <strong>{item.name}</strong>
                                  <span className="refund-item-meta">
                                    {formatINR(item.unit_price_paise)} × {item.quantity} ordered
                                    {item.refunded_quantity > 0 &&
                                      ` (${item.refunded_quantity} already refunded)`}
                                  </span>
                                </div>
                              </label>

                              <div className="refund-item-right">
                                {isChecked && item.refundable_quantity > 1 && (
                                  <label className="refund-qty-picker">
                                    <span>Qty:</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={item.refundable_quantity}
                                      value={selectedQty}
                                      onChange={(e) => updateRefundItemQty(item, e.target.value)}
                                    />
                                  </label>
                                )}
                                <strong className="refund-item-amount">
                                  {isChecked
                                    ? formatINR(selectedQty * item.unit_price_paise)
                                    : formatINR(item.quantity * item.unit_price_paise)}
                                </strong>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="total-row">
                        <span>Selected Refund Total:</span>
                        <strong>{formatINR(selectedRefundPaise)}</strong>
                      </div>

                      <label>
                        Reason
                        <input
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          required
                        />
                      </label>
                      <label>
                        Optional Damage / Proof Photo (uploads to Cloudinary)
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      <button
                        type="submit"
                        className="danger-btn"
                        disabled={busy || selectedRefundItems.length === 0}
                      >
                        {busy
                          ? 'Processing Return...'
                          : selectedRefundItems.length === 0
                            ? 'Select product(s) to return'
                            : `Return & Refund ${formatINR(selectedRefundPaise)}`}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {subTab === 'refunds' && (
        <div className="orders-stack">
          {allRefunds.length === 0 ? (
            <p className="refund-item-meta">No refunds found across your orders.</p>
          ) : (
            allRefunds.map((ref) => (
              <div key={ref.id} className="refund-history-item">
                <div>
                  <strong>{ref.razorpay_refund_id}</strong> ({ref.order_number}) —{' '}
                  {formatINR(ref.amount_paise)} ({ref.status}) · {formatIST(ref.created_at)}
                </div>
                <div className="refund-item-meta">Reason: {ref.reason}</div>
                {ref.items?.length > 0 && (
                  <div className="refund-item-meta">
                    Items: {ref.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                  </div>
                )}
                {ref.evidence_url && (
                  <a href={ref.evidence_url} target="_blank" rel="noreferrer">
                    View proof photo
                  </a>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}

export function CartView({
  products,
  cartItems,
  cartTotalPaise,
  updateCartQty,
  customerName,
  setCustomerName,
  customerPhone,
  setCustomerPhone,
  currentUser,
  onCheckout,
  onBrowseStorefront,
  onGoToAddress,
  busy,
}) {
  return (
    <section className="panel">
      <h2>My Cart ({cartItems.reduce((a, b) => a + b.quantity, 0)})</h2>
      {cartItems.length === 0 ? (
        <div>
          <p className="refund-item-meta">Your cart is currently empty.</p>
          <button
            type="button"
            className="secondary-btn"
            style={{ marginTop: '12px' }}
            onClick={onBrowseStorefront}
          >
            Browse Storefront
          </button>
        </div>
      ) : (
        <div className="layout">
          <div className="orders-stack">
            {cartItems.map((item) => {
              const p = products.find((prod) => prod.id === item.product_id);
              if (!p) return null;
              return (
                <div key={p.id} className="refund-item-row">
                  <div className="admin-product-cell">
                    <img src={p.image_url} alt={p.name} className="admin-thumb" />
                    <div>
                      <strong>{p.name}</strong>
                      <div className="refund-item-meta">{formatINR(p.price_paise)} each</div>
                    </div>
                  </div>
                  <div className="refund-item-right">
                    <div className="qty-controls" style={{ marginTop: 0 }}>
                      <button type="button" onClick={() => updateCartQty(p.id, -1, p.stock_qty)}>
                        -
                      </button>
                      <span>{item.quantity}</span>
                      <button
                        type="button"
                        disabled={item.quantity >= p.stock_qty}
                        onClick={() => updateCartQty(p.id, 1, p.stock_qty)}
                      >
                        +
                      </button>
                    </div>
                    <strong className="refund-item-amount">
                      {formatINR(p.price_paise * item.quantity)}
                    </strong>
                  </div>
                </div>
              );
            })}
          </div>

          <aside className="checkout-box">
            <h3>Checkout</h3>
            {currentUser?.address_line1 ? (
              <div className="auth-inline-info">
                <strong>Deliver to:</strong> {currentUser.address_line1}, {currentUser.city}{' '}
                {currentUser.postal_code}{' '}
                <button type="button" className="link-btn" onClick={onGoToAddress}>
                  Edit
                </button>
              </div>
            ) : (
              <p className="refund-item-meta" style={{ marginBottom: '12px' }}>
                No saved shipping address.{' '}
                <button type="button" className="link-btn" onClick={onGoToAddress}>
                  Add address
                </button>
              </p>
            )}
            <form onSubmit={onCheckout}>
              <label>
                Customer Name
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                />
              </label>
              <label>
                WhatsApp Number (with 91)
                <input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                />
              </label>
              <div className="total-row">
                <span>Total Payable:</span>
                <strong>{formatINR(cartTotalPaise)}</strong>
              </div>
              <button type="submit" className="primary-btn" disabled={busy || cartTotalPaise === 0}>
                {busy ? 'Processing...' : `Pay ${formatINR(cartTotalPaise)} with Razorpay`}
              </button>
            </form>
          </aside>
        </div>
      )}
    </section>
  );
}

export function PasswordResetView({ apiBase, authToken, currentUser, setBanner }) {
  const [useEmailCode, setUseEmailCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [infoMsg, setInfoMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setBanner(null);

    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }

    setBusy(true);
    try {
      const endpoint = useEmailCode ? '/api/auth/reset-password' : '/api/auth/change-password';
      const body = useEmailCode
        ? { email: currentUser.email, code: resetCode, newPassword }
        : { currentPassword, newPassword };

      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(useEmailCode ? {} : { Authorization: `Bearer ${authToken}` }),
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update password');

      setCurrentPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setCodeSent(false);
      setInfoMsg(useEmailCode ? 'Password reset successful' : '');
      setBanner({
        type: 'success',
        text: useEmailCode ? 'Password reset successful' : data.message || 'Password updated.',
      });
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendCode = async () => {
    setBusy(true);
    setErrorMsg('');
    setBanner(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: currentUser.email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send reset code');
      setCodeSent(true);
      const msg = data.dev_reset_code
        ? `Reset code (dev/PoC): ${data.dev_reset_code} — valid for 15 minutes.`
        : data.message;
      setInfoMsg(msg);
      setBanner({ type: 'success', text: data.message || `Reset code sent to ${currentUser.email}.` });
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel account-panel">
      <h2>Password Reset</h2>
      <p className="auth-subtitle">
        Update password for <strong>{currentUser.email}</strong>.
      </p>

      <div className="auth-mode-tabs">
        <button
          type="button"
          className={`admin-section-btn ${!useEmailCode ? 'active' : ''}`}
          onClick={() => {
            setUseEmailCode(false);
            setErrorMsg('');
          }}
        >
          Using Current Password
        </button>
        <button
          type="button"
          className={`admin-section-btn ${useEmailCode ? 'active' : ''}`}
          onClick={() => {
            setUseEmailCode(true);
            setCodeSent(false);
            setInfoMsg('');
            setErrorMsg('');
          }}
        >
          Using Email Reset Code
        </button>
      </div>

      {useEmailCode && !codeSent ? (
        <div>
          {infoMsg && <div className="auth-inline-info">{infoMsg}</div>}
          <p className="auth-subtitle">
            Send a 6-digit password reset code to <strong>{currentUser.email}</strong>.
          </p>
          {errorMsg && (
            <div className="auth-inline-error" role="alert">
              {errorMsg}
            </div>
          )}
          <button type="button" className="primary-btn" onClick={handleSendCode} disabled={busy}>
            {busy ? 'Sending Code...' : 'Send Reset Code'}
          </button>
        </div>
      ) : (
        <>
          {useEmailCode && infoMsg && <div className="auth-inline-info">{infoMsg}</div>}

          <form onSubmit={handleChangePassword}>
            {!useEmailCode ? (
              <label>
                Current Password
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </label>
            ) : (
              <label>
                6-Digit Reset Code
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="123456"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
            )}

            <label>
              New Password (min 6 characters)
              <div className="password-input-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="small-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            <label>
              Confirm New Password
              <input
                type={showPassword ? 'text' : 'password'}
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </label>

            {errorMsg && (
              <div className="auth-inline-error" role="alert">
                {errorMsg}
              </div>
            )}

            <button type="submit" className="primary-btn" disabled={busy}>
              {busy ? 'Updating...' : 'Update Password'}
            </button>
          </form>

          {useEmailCode && (
            <p className="auth-switch-text">
              Didn&apos;t receive the code?{' '}
              <button type="button" className="link-btn" onClick={handleSendCode} disabled={busy}>
                Resend code
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
