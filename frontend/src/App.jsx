import { useEffect, useState } from 'react';
import './App.css';

const API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

const formatINR = (paise) => `₹${(paise / 100).toFixed(2)}`;
const formatIST = (iso) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export default function App() {
  const [tab, setTab] = useState('store'); // 'store' | 'track' | 'admin'
  const [products, setProducts] = useState([]);
  const [cacheInfo, setCacheInfo] = useState('');
  const [cart, setCart] = useState({});
  const [customerName, setCustomerName] = useState('Mohsin');
  const [customerPhone, setCustomerPhone] = useState('918825508918');
  const [banner, setBanner] = useState(null);
  const [busy, setBusy] = useState(false);

  // Order Tracker & Photo Refund state
  const [lookupOrderNum, setLookupOrderNum] = useState('');
  const [trackedOrder, setTrackedOrder] = useState(null);
  const [refundReason, setRefundReason] = useState('Testing instant PoC refund');
  const [proofFile, setProofFile] = useState(null);

  // Admin state
  const [adminKey, setAdminKey] = useState('poc_admin_secret_2026');
  const [adminOrders, setAdminOrders] = useState([]);
  const [stockEdits, setStockEdits] = useState({});

  const loadProducts = async () => {
    const res = await fetch(`${API}/api/products`);
    const data = await res.json();
    setProducts(data.products || []);
    setCacheInfo(`Source: ${data.source?.toUpperCase()} (${data.latency_ms} ms)`);
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const updateCartQty = (productId, delta, maxStock) => {
    setCart((prev) => {
      const next = Math.max(0, Math.min(maxStock, (prev[productId] || 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[productId];
      else copy[productId] = next;
      return copy;
    });
  };

  const cartItems = Object.entries(cart).map(([product_id, quantity]) => ({
    product_id: Number(product_id),
    quantity,
  }));

  const cartTotalPaise = cartItems.reduce((sum, item) => {
    const prod = products.find((p) => p.id === item.product_id);
    return sum + (prod ? prod.price_paise * item.quantity : 0);
  }, 0);

  // Checkout -> Lock Stock -> Open Razorpay Modal -> Verify Signature
  const handleCheckout = async (e) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    setBusy(true);
    setBanner(null);

    try {
      const res = await fetch(`${API}/api/orders/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: customerName,
          customer_phone: customerPhone,
          items: cartItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');

      await loadProducts();

      const options = {
        key: data.razorpay.key_id,
        amount: data.razorpay.amount,
        currency: data.razorpay.currency,
        name: '₹1 Commerce PoC',
        description: `Order ${data.order.order_number}`,
        order_id: data.razorpay.order_id,
        prefill: { name: customerName, contact: customerPhone },
        handler: async (response) => {
          const verifyRes = await fetch(`${API}/api/orders/verify-payment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(response),
          });
          const verifyData = await verifyRes.json();
          if (verifyRes.ok) {
            setCart({});
            setLookupOrderNum(data.order.order_number);
            setBanner({
              type: 'success',
              text: `Payment captured! Order ${verifyData.order_number} is PAID & WhatsApp receipt triggered.`,
            });
            fetchOrderDetails(data.order.order_number);
            setTab('track');
          } else {
            setBanner({ type: 'error', text: verifyData.error || 'Payment verification failed' });
          }
        },
        modal: {
          ondismiss: async () => {
            const cancelRes = await fetch(`${API}/api/orders/${data.order.order_number}/cancel`, {
              method: 'POST',
            });
            await loadProducts();
            setLookupOrderNum(data.order.order_number);
            if (cancelRes.ok) {
              setBanner({
                type: 'warn',
                text: `Checkout cancelled. Order ${data.order.order_number} marked FAILED & stock restored.`,
              });
            } else {
              setBanner({
                type: 'error',
                text: `Checkout dismissed, but cancel API failed (HTTP ${cancelRes.status}).`,
              });
            }
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const fetchOrderDetails = async (orderNumberToFetch = lookupOrderNum) => {
    if (!orderNumberToFetch.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`${API}/api/orders/${orderNumberToFetch.trim()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found');
      setTrackedOrder(data.order);
    } catch (err) {
      setTrackedOrder(null);
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  // Upload optional proof image to Cloudinary -> Trigger Refund
  const handleRefund = async (e) => {
    e.preventDefault();
    if (!trackedOrder) return;
    setBusy(true);
    setBanner(null);

    try {
      let evidence_url = null;

      if (proofFile) {
        const formData = new FormData();
        formData.append('image', proofFile);
        const upRes = await fetch(`${API}/api/upload`, {
          method: 'POST',
          body: formData,
        });
        const upData = await upRes.json();
        if (!upRes.ok) throw new Error(upData.error || 'Image upload failed');
        evidence_url = upData.url;
      }

      const refRes = await fetch(`${API}/api/orders/${trackedOrder.order_number}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: refundReason, evidence_url }),
      });
      const refData = await refRes.json();
      if (!refRes.ok) throw new Error(refData.error || 'Refund failed');

      setBanner({
        type: 'success',
        text: `Refund ${refData.refund.razorpay_refund_id} processed! Stock restored & WhatsApp alert sent.`,
      });
      setProofFile(null);
      await fetchOrderDetails(trackedOrder.order_number);
      await loadProducts();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const loadAdminOrders = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${API}/api/orders`, {
        headers: { 'x-admin-key': adminKey },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unauthorized');
      setAdminOrders(data.orders || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleStockUpdate = async (productId) => {
    const newQty = Number(stockEdits[productId]);
    if (!Number.isInteger(newQty) || newQty < 0) return;
    const res = await fetch(`${API}/api/products/${productId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': adminKey,
      },
      body: JSON.stringify({ stock_qty: newQty }),
    });
    if (res.ok) {
      setBanner({ type: 'success', text: `Product #${productId} stock updated to ${newQty} & Redis cache busted.` });
      await loadProducts();
    }
  };

  return (
    <div className="container">
      <header className="topbar">
        <div>
          <h1>₹1 Full-Stack Commerce PoC</h1>
          <small className="badge">{cacheInfo}</small>
        </div>
        <nav className="tabs">
          <button className={tab === 'store' ? 'active' : ''} onClick={() => setTab('store')}>
            Storefront ({cartItems.reduce((a, b) => a + b.quantity, 0)})
          </button>
          <button className={tab === 'track' ? 'active' : ''} onClick={() => setTab('track')}>
            Track & Refund
          </button>
          <button
            className={tab === 'admin' ? 'active' : ''}
            onClick={() => {
              setTab('admin');
              loadAdminOrders();
            }}
          >
            Admin Dashboard
          </button>
        </nav>
      </header>

      {banner && <div className={`banner ${banner.type}`}>{banner.text}</div>}

      {tab === 'store' && (
        <div className="layout">
          <section className="grid">
            {products.map((p) => {
              const qty = cart[p.id] || 0;
              const soldOut = p.stock_qty === 0;
              return (
                <div key={p.id} className="card">
                  <img src={p.image_url} alt={p.name} />
                  <div className="card-body">
                    <span className="sku">{p.sku}</span>
                    <h3>{p.name}</h3>
                    <p>{p.description}</p>
                    <div className="meta">
                      <strong>{formatINR(p.price_paise)}</strong>
                      <span className={soldOut ? 'out' : 'in'}>
                        {soldOut ? 'Out of Stock' : `${p.stock_qty} in stock`}
                      </span>
                    </div>
                    <div className="qty-controls">
                      <button disabled={qty === 0} onClick={() => updateCartQty(p.id, -1, p.stock_qty)}>
                        -
                      </button>
                      <span>{qty}</span>
                      <button
                        disabled={soldOut || qty >= p.stock_qty}
                        onClick={() => updateCartQty(p.id, 1, p.stock_qty)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          <aside className="checkout-box">
            <h2>Checkout</h2>
            <form onSubmit={handleCheckout}>
              <label>
                Customer Name
                <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
              </label>
              <label>
                WhatsApp Number (with 91)
                <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} required />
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

      {tab === 'track' && (
        <section className="panel">
          <h2>Order Status & Photo-Assisted Refund</h2>
          <div className="search-row">
            <input
              placeholder="Enter Order Number (e.g., ORD-...)"
              value={lookupOrderNum}
              onChange={(e) => setLookupOrderNum(e.target.value)}
            />
            <button onClick={() => fetchOrderDetails()} disabled={busy}>
              Lookup Order
            </button>
          </div>

          {trackedOrder && (
            <div className="order-card">
              <p>
                <strong>Order:</strong> {trackedOrder.order_number} |{' '}
                <span className={`status ${trackedOrder.status}`}>{trackedOrder.status}</span>
              </p>
              <p>
                <strong>Customer:</strong> {trackedOrder.customer_name} ({trackedOrder.customer_phone})
              </p>
              <p>
                <strong>Amount:</strong> {formatINR(trackedOrder.total_paise)} |{' '}
                <strong>Placed:</strong> {formatIST(trackedOrder.created_at)}
              </p>
              <ul>
                {trackedOrder.items?.map((item, idx) => (
                  <li key={idx}>
                    {item.name} × {item.quantity} ({formatINR(item.unit_price_paise * item.quantity)})
                  </li>
                ))}
              </ul>

              {trackedOrder.status === 'PAID' && (
                <form className="refund-form" onSubmit={handleRefund}>
                  <h3>Request Instant Refund</h3>
                  <label>
                    Reason
                    <input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required />
                  </label>
                  <label>
                    Optional Damage / Proof Photo (uploads to Cloudinary)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  <button type="submit" className="danger-btn" disabled={busy}>
                    {busy ? 'Uploading & Refunding...' : `Refund ${formatINR(trackedOrder.total_paise)}`}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'admin' && (
        <section className="panel">
          <h2>Admin Inventory & Orders</h2>
          <div className="search-row">
            <input
              type="password"
              value={adminKey}
              onChange={(e) => setAdminKey(e.target.value)}
              placeholder="x-admin-key"
            />
            <button onClick={loadAdminOrders}>Refresh Orders</button>
          </div>

          <h3>Manage Stock (Busts Redis Cache)</h3>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Product</th>
                <th>Current Stock</th>
                <th>New Stock</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>{p.name}</td>
                  <td>{p.stock_qty}</td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      placeholder={String(p.stock_qty)}
                      value={stockEdits[p.id] ?? ''}
                      onChange={(e) => setStockEdits({ ...stockEdits, [p.id]: e.target.value })}
                    />
                  </td>
                  <td>
                    <button onClick={() => handleStockUpdate(p.id)}>Update</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>Recent Orders</h3>
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Customer</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Created (IST)</th>
              </tr>
            </thead>
            <tbody>
              {adminOrders.map((o) => (
                <tr key={o.id}>
                  <td>{o.order_number}</td>
                  <td>{o.customer_name}</td>
                  <td>{formatINR(o.total_paise)}</td>
                  <td>
                    <span className={`status ${o.status}`}>{o.status}</span>
                  </td>
                  <td>{formatIST(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}