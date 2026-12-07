import { Fragment, useEffect, useRef, useState } from 'react';
import { formatINR, formatIST } from '../utils/format.js';

const EMPTY_NEW_PRODUCT = {
  sku: '',
  name: '',
  description: '',
  priceRupees: '1.00',
  stockQty: '10',
  imageUrl: '',
  isActive: true,
};

async function parseJsonResponse(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Unexpected server response (HTTP ${res.status})`);
  }
}

export default function AdminDashboard({
  apiBase,
  authToken,
  onProductsChanged,
  onOpenOrderInRefund,
  setBanner,
}) {
  const [busy, setBusy] = useState(false);
  const [activeSection, setActiveSection] = useState(null); // null | 'add' | 'products' | 'orders'
  const [adminProducts, setAdminProducts] = useState([]);
  const [adminOrders, setAdminOrders] = useState([]);

  // Add Product state
  const [newProduct, setNewProduct] = useState(EMPTY_NEW_PRODUCT);
  const [newProductFile, setNewProductFile] = useState(null);

  // Edit Product state
  const [editingProductId, setEditingProductId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [editProductFile, setEditProductFile] = useState(null);

  // Order filters & detail inspection
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const selectedOrderRef = useRef(null);
  const ordersTableScrollRef = useRef(null);

  const uploadImageToCloudinary = async (file) => {
    const formData = new FormData();
    formData.append('image', file);
    const upRes = await fetch(`${apiBase}/api/upload`, {
      method: 'POST',
      body: formData,
    });
    const upData = await parseJsonResponse(upRes);
    if (!upRes.ok) throw new Error(upData.error || 'Image upload failed');
    return upData.url;
  };

  const getAdminHeaders = (extra = {}) => ({
    ...extra,
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  const fetchAdminPayload = async (token, status, q) => {
    const params = new URLSearchParams();
    if (status && status !== 'ALL') params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    const queryString = params.toString() ? `?${params.toString()}` : '';
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    const [prodRes, ordRes] = await Promise.all([
      fetch(`${apiBase}/api/products/all`, {
        headers: authHeaders,
      }),
      fetch(`${apiBase}/api/orders${queryString}`, {
        headers: authHeaders,
      }),
    ]);

    const [prodData, ordData] = await Promise.all([
      parseJsonResponse(prodRes),
      parseJsonResponse(ordRes),
    ]);
    if (!prodRes.ok) throw new Error(prodData.error || 'Failed to load products');
    if (!ordRes.ok) throw new Error(ordData.error || 'Failed to load orders');

    return {
      products: prodData.products || [],
      orders: ordData.orders || [],
    };
  };

  const loadAdminData = async (overrides = {}) => {
    const activeStatus = overrides.status ?? statusFilter;
    const activeSearch = overrides.q ?? searchQuery;
    setBusy(true);
    try {
      const data = await fetchAdminPayload(authToken, activeStatus, activeSearch);
      setAdminProducts(data.products);
      setAdminOrders(data.orders);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchAdminPayload(authToken, 'ALL', '')
      .then((data) => {
        if (cancelled) return;
        setAdminProducts(data.products);
        setAdminOrders(data.orders);
      })
      .catch((err) => {
        if (cancelled) return;
        setBanner({ type: 'error', text: err.message });
      });
    return () => {
      cancelled = true;
    };
    // Initial load when Admin tab mounts; subsequent refreshes are user-triggered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);

    try {
      let imageUrl = newProduct.imageUrl.trim();
      if (newProductFile) {
        imageUrl = await uploadImageToCloudinary(newProductFile);
      }
      if (!imageUrl) {
        throw new Error('Please upload an image file or provide an Image URL.');
      }

      const pricePaise = Math.round(Number(newProduct.priceRupees) * 100);
      const stockQty = Number(newProduct.stockQty);

      const res = await fetch(`${apiBase}/api/products`, {
        method: 'POST',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sku: newProduct.sku.trim(),
          name: newProduct.name.trim(),
          description: newProduct.description.trim(),
          price_paise: pricePaise,
          stock_qty: stockQty,
          image_url: imageUrl,
          is_active: newProduct.isActive,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Failed to create product');

      setBanner({
        type: 'success',
        text: `Product "${data.product.name}" (${data.product.sku}) created & Redis cache invalidated.`,
      });
      setNewProduct(EMPTY_NEW_PRODUCT);
      setNewProductFile(null);
      await Promise.all([loadAdminData(), onProductsChanged()]);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const cancelEditingProduct = () => {
    setEditingProductId(null);
    setEditDraft(null);
    setEditProductFile(null);
  };

  const startEditingProduct = (product) => {
    if (editingProductId === product.id) {
      cancelEditingProduct();
      return;
    }
    setEditingProductId(product.id);
    setEditProductFile(null);
    setEditDraft({
      sku: product.sku,
      name: product.name,
      description: product.description || '',
      priceRupees: (product.price_paise / 100).toFixed(2),
      stockQty: String(product.stock_qty),
      imageUrl: product.image_url,
      isActive: product.is_active,
    });
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (!editingProductId || !editDraft) return;
    setBusy(true);
    setBanner(null);

    try {
      let imageUrl = editDraft.imageUrl.trim();
      if (editProductFile) {
        imageUrl = await uploadImageToCloudinary(editProductFile);
      }

      const pricePaise = Math.round(Number(editDraft.priceRupees) * 100);
      const stockQty = Number(editDraft.stockQty);

      const res = await fetch(`${apiBase}/api/products/${editingProductId}`, {
        method: 'PATCH',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sku: editDraft.sku.trim(),
          name: editDraft.name.trim(),
          description: editDraft.description.trim(),
          price_paise: pricePaise,
          stock_qty: stockQty,
          image_url: imageUrl,
          is_active: editDraft.isActive,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Failed to update product');

      setBanner({
        type: 'success',
        text: `Updated "${data.product.name}" (${formatINR(data.product.price_paise)}, stock ${data.product.stock_qty}) & busted Redis cache.`,
      });
      setEditingProductId(null);
      setEditDraft(null);
      setEditProductFile(null);
      await Promise.all([loadAdminData(), onProductsChanged()]);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const toggleProductActive = async (product) => {
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/products/${product.id}`, {
        method: 'PATCH',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ is_active: !product.is_active }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Failed to toggle product status');
      setBanner({
        type: 'success',
        text: `"${data.product.name}" is now ${data.product.is_active ? 'active' : 'hidden'} on storefront.`,
      });
      await Promise.all([loadAdminData(), onProductsChanged()]);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const hiddenProducts = adminProducts.filter((p) => !p.is_active);
  const activeProducts = adminProducts.filter((p) => p.is_active);
  const orderedAdminProducts = [...hiddenProducts, ...activeProducts];

  const moveActiveProduct = async (activeIndex, direction) => {
    const targetIndex = activeIndex + direction;
    if (targetIndex < 0 || targetIndex >= activeProducts.length) return;

    const previousProducts = adminProducts;
    const nextActive = [...activeProducts];
    const [moved] = nextActive.splice(activeIndex, 1);
    nextActive.splice(targetIndex, 0, moved);
    const nextAll = [...hiddenProducts, ...nextActive];

    setAdminProducts(nextAll);
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/products/reorder`, {
        method: 'POST',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ orderedIds: nextActive.map((p) => p.id) }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Failed to reorder products');
      setAdminProducts(data.products || nextAll);
      setBanner({
        type: 'success',
        text: `Moved "${moved.name}" ${direction < 0 ? 'up' : 'down'} & updated storefront order.`,
      });
      await onProductsChanged();
    } catch (err) {
      setAdminProducts(previousProducts);
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const inspectOrder = async (orderNumber) => {
    if (selectedOrder?.order_number === orderNumber) {
      setSelectedOrder(null);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/orders/${orderNumber}`);
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Failed to load order details');
      setSelectedOrder(data.order);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!selectedOrder) return;
    if (ordersTableScrollRef.current && ordersTableScrollRef.current.scrollLeft > 0) {
      ordersTableScrollRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
    if (selectedOrderRef.current) {
      selectedOrderRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedOrder]);

  const selectSection = (section) => {
    setActiveSection(section);
    setBanner(null);
  };

  return (
    <section className="panel">
      <div className="admin-header">
        <h2>Admin Product & Order Management</h2>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => loadAdminData()}
          disabled={busy}
        >
          {busy ? 'Loading...' : 'Refresh Admin Data'}
        </button>
      </div>

      <div className="admin-section-tabs" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'add'}
          className={`admin-section-btn ${activeSection === 'add' ? 'active' : ''}`}
          onClick={() => selectSection('add')}
        >
          Add Product
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'products'}
          className={`admin-section-btn ${activeSection === 'products' ? 'active' : ''}`}
          onClick={() => selectSection('products')}
        >
          Manage Products ({adminProducts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'orders'}
          className={`admin-section-btn ${activeSection === 'orders' ? 'active' : ''}`}
          onClick={() => selectSection('orders')}
        >
          Orders and Refunds ({adminOrders.length})
        </button>
      </div>

      {activeSection === 'add' && (
        <form className="admin-subcard" onSubmit={handleCreateProduct}>
          <h3>Add New Product</h3>
          <div className="admin-form-grid">
            <label>
              SKU
              <input
                value={newProduct.sku}
                onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                placeholder="e.g. POC-MUG-04"
                required
              />
            </label>
            <label>
              Name
              <input
                value={newProduct.name}
                onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                placeholder="Product title"
                required
              />
            </label>
            <label>
              Price (₹)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={newProduct.priceRupees}
                onChange={(e) => setNewProduct({ ...newProduct, priceRupees: e.target.value })}
                required
              />
            </label>
            <label>
              Stock Qty
              <input
                type="number"
                min="0"
                step="1"
                value={newProduct.stockQty}
                onChange={(e) => setNewProduct({ ...newProduct, stockQty: e.target.value })}
                required
              />
            </label>
          </div>
          <label>
            Description
            <input
              value={newProduct.description}
              onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
              placeholder="Short product description"
            />
          </label>
          <div className="admin-form-grid">
            <label>
              Upload Image (Cloudinary)
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setNewProductFile(e.target.files?.[0] || null)}
              />
            </label>
            <label>
              Or Image URL
              <input
                type="url"
                value={newProduct.imageUrl}
                onChange={(e) => setNewProduct({ ...newProduct, imageUrl: e.target.value })}
                placeholder="https://res.cloudinary.com/..."
              />
            </label>
          </div>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={newProduct.isActive}
              onChange={(e) => setNewProduct({ ...newProduct, isActive: e.target.checked })}
            />
            <span>Active on storefront</span>
          </label>
          <button type="submit" className="primary-btn" disabled={busy}>
            {busy ? 'Saving...' : 'Create Product'}
          </button>
        </form>
      )}

      {activeSection === 'products' && (
        <>
          <h3>Manage Products ({adminProducts.length})</h3>
          <div className="table-scroll">
            <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Product</th>
            <th>SKU</th>
            <th>Price</th>
            <th>Stock</th>
            <th>Visibility</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {orderedAdminProducts.map((p, index) => {
            const isEditing = editingProductId === p.id && editDraft;
            const activeIndex = index - hiddenProducts.length;
            return (
              <Fragment key={p.id}>
                <tr>
                  <td>
                    {p.is_active ? (
                      <div className="reorder-buttons">
                        <button
                          type="button"
                          className="small-btn arrow-btn"
                          title="Move up"
                          aria-label={`Move ${p.name} up`}
                          disabled={busy || activeIndex === 0}
                          onClick={() => moveActiveProduct(activeIndex, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="small-btn arrow-btn"
                          title="Move down"
                          aria-label={`Move ${p.name} down`}
                          disabled={busy || activeIndex === activeProducts.length - 1}
                          onClick={() => moveActiveProduct(activeIndex, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    ) : (
                      <span className="muted-dash" title="Hidden items stay at top">
                        —
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="admin-product-cell">
                      <img src={p.image_url} alt={p.name} className="admin-thumb" />
                      <div>
                        <strong>{p.name}</strong>
                        <div className="refund-item-meta">ID #{p.id}</div>
                      </div>
                    </div>
                  </td>
                  <td>{p.sku}</td>
                  <td>{formatINR(p.price_paise)}</td>
                  <td>{p.stock_qty}</td>
                  <td>
                    <span className={`status ${p.is_active ? 'PAID' : 'FAILED'}`}>
                      {p.is_active ? 'ACTIVE' : 'HIDDEN'}
                    </span>
                  </td>
                  <td>
                    <div className="admin-actions">
                      <button type="button" className="small-btn" onClick={() => startEditingProduct(p)}>
                        {isEditing ? 'Close' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="small-btn"
                        disabled={busy}
                        onClick={() => toggleProductActive(p)}
                      >
                        {p.is_active ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </td>
                </tr>
                {isEditing && (
                  <tr className="inline-edit-row">
                    <td colSpan={7}>
                      <form className="admin-subcard inline-edit-card" onSubmit={handleSaveProduct}>
                        <div className="admin-header">
                          <h3>Edit Product #{p.id}</h3>
                          <button type="button" className="link-btn" onClick={cancelEditingProduct}>
                            Cancel
                          </button>
                        </div>
                        <div className="admin-form-grid">
                          <label>
                            SKU
                            <input
                              value={editDraft.sku}
                              onChange={(e) => setEditDraft({ ...editDraft, sku: e.target.value })}
                              required
                            />
                          </label>
                          <label>
                            Name
                            <input
                              value={editDraft.name}
                              onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                              required
                            />
                          </label>
                          <label>
                            Price (₹)
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={editDraft.priceRupees}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, priceRupees: e.target.value })
                              }
                              required
                            />
                          </label>
                          <label>
                            Stock Qty
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={editDraft.stockQty}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, stockQty: e.target.value })
                              }
                              required
                            />
                          </label>
                        </div>
                        <label>
                          Description
                          <input
                            value={editDraft.description}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, description: e.target.value })
                            }
                          />
                        </label>
                        <div className="admin-form-grid">
                          <label>
                            Replace Image (Cloudinary)
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => setEditProductFile(e.target.files?.[0] || null)}
                            />
                          </label>
                          <label>
                            Image URL
                            <input
                              type="url"
                              value={editDraft.imageUrl}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, imageUrl: e.target.value })
                              }
                              required
                            />
                          </label>
                        </div>
                        <label className="checkbox-inline">
                          <input
                            type="checkbox"
                            checked={editDraft.isActive}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, isActive: e.target.checked })
                            }
                          />
                          <span>Active on storefront</span>
                        </label>
                        <button type="submit" className="primary-btn" disabled={busy}>
                          {busy ? 'Saving Changes...' : 'Save Product Changes'}
                        </button>
                      </form>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
            </table>
          </div>
        </>
      )}

      {activeSection === 'orders' && (
        <>
          <h3>Orders & Itemized Refunds ({adminOrders.length})</h3>
          <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          loadAdminData();
        }}
      >
        <select
          value={statusFilter}
          onChange={(e) => {
            const nextStatus = e.target.value;
            setStatusFilter(nextStatus);
            loadAdminData({ status: nextStatus });
          }}
        >
          <option value="ALL">All Statuses</option>
          <option value="CREATED">CREATED</option>
          <option value="PAID">PAID</option>
          <option value="PARTIALLY_REFUNDED">PARTIALLY_REFUNDED</option>
          <option value="REFUNDED">REFUNDED</option>
          <option value="FAILED">FAILED</option>
        </select>
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by Order #, customer name, or phone..."
        />
        <button type="submit" disabled={busy}>
          Filter
        </button>
      </form>

      <div ref={ordersTableScrollRef} className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Order #</th>
              <th>Customer</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Created (IST)</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            {adminOrders.map((o) => {
              const isInspecting = selectedOrder?.order_number === o.order_number;
              return (
                <Fragment key={o.id}>
                  <tr>
                    <td>{o.order_number}</td>
                    <td>
                      <div>{o.customer_name}</div>
                      <div className="refund-item-meta">{o.customer_phone}</div>
                    </td>
                    <td>
                      <div>{formatINR(o.total_paise)}</div>
                      {o.refunded_paise > 0 && (
                        <div className="refund-item-meta">
                          Refunded: {formatINR(o.refunded_paise)} ({o.refund_count})
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`status ${o.status}`}>{o.status}</span>
                    </td>
                    <td>{formatIST(o.created_at)}</td>
                    <td>
                      <button
                        type="button"
                        className="small-btn"
                        onClick={() => inspectOrder(o.order_number)}
                      >
                        {isInspecting ? 'Hide' : 'Details'}
                      </button>
                    </td>
                  </tr>
                  {isInspecting && (
                    <tr className="inline-edit-row">
                      <td colSpan={6}>
                        <div ref={selectedOrderRef} className="admin-subcard inline-edit-card">
                          <div className="admin-header">
                            <h3>
                              Order {selectedOrder.order_number}{' '}
                              <span className={`status ${selectedOrder.status}`}>
                                {selectedOrder.status}
                              </span>
                            </h3>
                            <div className="admin-actions">
                              {(selectedOrder.status === 'PAID' ||
                                selectedOrder.status === 'PARTIALLY_REFUNDED') && (
                                <button
                                  type="button"
                                  className="small-btn"
                                  onClick={() => onOpenOrderInRefund(selectedOrder.order_number)}
                                >
                                  Issue / Manage Refund →
                                </button>
                              )}
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => setSelectedOrder(null)}
                              >
                                Close
                              </button>
                            </div>
                          </div>

                          <p>
                            <strong>Customer:</strong> {selectedOrder.customer_name} (
                            {selectedOrder.customer_phone}) | <strong>Total:</strong>{' '}
                            {formatINR(selectedOrder.total_paise)} | <strong>Refunded:</strong>{' '}
                            {formatINR(selectedOrder.refunded_paise || 0)} |{' '}
                            <strong>Placed:</strong> {formatIST(selectedOrder.created_at)}
                          </p>

                          <div className="table-scroll">
                            <table>
                              <thead>
                                <tr>
                                  <th>SKU</th>
                                  <th>Item</th>
                                  <th>Ordered</th>
                                  <th>Refunded</th>
                                  <th>Unit Price</th>
                                  <th>Line Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {selectedOrder.items?.map((item) => (
                                  <tr key={item.order_item_id}>
                                    <td>{item.sku}</td>
                                    <td>{item.name}</td>
                                    <td>{item.quantity}</td>
                                    <td>{item.refunded_quantity}</td>
                                    <td>{formatINR(item.unit_price_paise)}</td>
                                    <td>{formatINR(item.unit_price_paise * item.quantity)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="refund-history">
                            <h4>Itemized Refund History ({selectedOrder.refunds?.length || 0})</h4>
                            {selectedOrder.refunds?.length > 0 ? (
                              selectedOrder.refunds.map((ref) => (
                                <div key={ref.id} className="refund-history-item">
                                  <div>
                                    <strong>{ref.razorpay_refund_id}</strong> —{' '}
                                    {formatINR(ref.amount_paise)} ({ref.status}) ·{' '}
                                    {formatIST(ref.created_at)}
                                  </div>
                                  <div className="refund-item-meta">Reason: {ref.reason}</div>
                                  {ref.items?.length > 0 && (
                                    <div className="refund-item-meta">
                                      Refunded Items:{' '}
                                      {ref.items
                                        .map((it) => `${it.name} × ${it.quantity}`)
                                        .join(', ')}
                                    </div>
                                  )}
                                  {ref.evidence_url && (
                                    <a href={ref.evidence_url} target="_blank" rel="noreferrer">
                                      View proof photo
                                    </a>
                                  )}
                                </div>
                              ))
                            ) : (
                              <p className="refund-item-meta">
                                No refunds recorded for this order.
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
        </>
      )}
    </section>
  );
}
