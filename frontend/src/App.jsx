import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AddressView,
  CartView,
  OrdersView,
  PasswordResetView,
  ProfileView,
} from './components/AccountPages.jsx';
import AdminDashboard from './components/AdminDashboard.jsx';
import AuthPage from './components/AuthPage.jsx';
import ProductDescription from './components/ProductDescription.jsx';
import { filterAndSortProducts } from './utils/catalog.js';
import { downloadOrderInvoice, formatINR, formatIST } from './utils/format.js';
import { openDualModeCheckout } from './utils/razorpayCheckout.js';
import './App.css';

const API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';
const ADMIN_EMAIL = 'mohsinsang@gmail.com';

export default function App() {
  const [tab, setTab] = useState('store'); // 'store' | 'track' | 'admin'
  const [products, setProducts] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [priceSort, setPriceSort] = useState('default'); // 'default' | 'low-to-high' | 'high-to-low'
  const [inStockOnly, setInStockOnly] = useState(false);
  const [lastPurchasedOrder, setLastPurchasedOrder] = useState('');
  const [cart, setCart] = useState({});
  const [customerName, setCustomerName] = useState('Mohsin');
  const [customerPhone, setCustomerPhone] = useState('918825508918');
  const [banner, setBannerState] = useState(null);
  const [bannerId, setBannerId] = useState(0);
  const setBanner = useCallback((next) => {
    setBannerState(next);
    if (next) {
      setBannerId((id) => id + 1);
    }
  }, []);
  const [busy, setBusy] = useState(false);

  // Order Tracker & Photo Refund state
  const [lookupOrderNum, setLookupOrderNum] = useState('');
  const [trackedOrder, setTrackedOrder] = useState(null);
  const [refundSelection, setRefundSelection] = useState({});
  const [refundReason, setRefundReason] = useState('Testing instant PoC refund');
  const [proofFile, setProofFile] = useState(null);

  // Auth state
  const [authToken, setAuthToken] = useState(() => {
    try {
      return localStorage.getItem('auth_token') || '';
    } catch {
      return '';
    }
  });
  const [currentUser, setCurrentUser] = useState(null);
  const [myOrders, setMyOrders] = useState([]);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [userMenuAlign, setUserMenuAlign] = useState('right');
  const userMenuRef = useRef(null);
  const checkoutBoxRef = useRef(null);
  const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  const isAdminUser = Boolean(
    currentUser &&
      (currentUser.email?.toLowerCase() === ADMIN_EMAIL || currentUser.role === 'ADMIN')
  );

  // Theme state
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [darkMode]);

  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/products`);
      const data = await res.json();
      setProducts(data.products || []);
    } catch (err) {
      setBanner({ type: 'error', text: `Failed to load catalog: ${err.message}` });
    }
  }, [setBanner]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 3000);
    return () => clearTimeout(timer);
  }, [banner, setBanner]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/api/products`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setProducts(data.products || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setBanner({ type: 'error', text: `Failed to load catalog: ${err.message}` });
      });
    return () => {
      cancelled = true;
    };
  }, [setBanner]);

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Session expired');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setCurrentUser(data.user);
        setCustomerName(data.user.name);
        if (data.user.phone) setCustomerPhone(data.user.phone);
      })
      .catch(() => {
        if (cancelled) return;
        setAuthToken('');
        setCurrentUser(null);
        setTab((prev) => (prev === 'admin' ? 'store' : prev));
        try {
          localStorage.removeItem('auth_token');
        } catch {
          // Ignore storage errors
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const refreshMyOrders = useCallback(async () => {
    if (!authToken) {
      setMyOrders([]);
      return;
    }
    try {
      const res = await fetch(`${API}/api/orders/my`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setMyOrders(data.orders || []);
    } catch {
      // Non-fatal helper list
    }
  }, [authToken]);

  useEffect(() => {
    if (!currentUser || !authToken) return;
    if (tab !== 'orders' && tab !== 'track') return;
    let cancelled = false;
    fetch(`${API}/api/orders/my`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setMyOrders(data.orders || []);
        }
      })
      .catch(() => {
        // Non-fatal helper list
      });
    return () => {
      cancelled = true;
    };
  }, [tab, currentUser, authToken]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutsideClick = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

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

  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  const cartTotalPaise = cartItems.reduce((sum, item) => {
    const prod = products.find((p) => p.id === item.product_id);
    return sum + (prod ? prod.price_paise * item.quantity : 0);
  }, 0);

  const scrollToCheckout = () => {
    checkoutBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Checkout -> Lock Stock -> Open Razorpay Modal -> Verify Signature
  const handleCheckout = async (e) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    setBusy(true);
    setBanner(null);

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(`${API}/api/orders/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customer_name: customerName,
          customer_phone: customerPhone,
          items: cartItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');

      await loadProducts();

      await openDualModeCheckout({
        keyId: data.razorpay.key_id,
        amountPaise: data.razorpay.amount,
        currency: data.razorpay.currency,
        razorpayOrderId: data.razorpay.order_id,
        name: '₹1 Commerce PoC',
        description: `Order ${data.order.order_number}`,
        customerName,
        customerPhone,
        customerEmail: currentUser?.email || '',
        onSuccess: async (response) => {
          try {
            const verifyRes = await fetch(`${API}/api/orders/verify-payment`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(response),
            });
            const verifyData = await verifyRes.json();
            if (verifyRes.ok) {
              setCart({});
              setLastPurchasedOrder(verifyData.order_number);
              setLookupOrderNum(data.order.order_number);
              setBanner({
                type: 'success',
                text: `Payment captured! Order ${verifyData.order_number} is PAID & WhatsApp receipt triggered.`,
              });
              if (currentUser) {
                await refreshMyOrders();
                setTab('orders');
              } else {
                fetchOrderDetails(data.order.order_number);
                setTab('track');
              }
            } else {
              setBanner({ type: 'error', text: verifyData.error || 'Payment verification failed' });
            }
          } catch (verifyErr) {
            setBanner({
              type: 'error',
              text: verifyErr.message || 'Payment verification failed',
            });
          }
        },
        onFailure: async () => {
          try {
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
          } catch (cancelErr) {
            setBanner({
              type: 'error',
              text: cancelErr.message || 'Failed to cancel checkout order.',
            });
          }
        },
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const initRefundSelection = (order) => {
    const refundable = (order?.items || []).filter((item) => item.refundable_quantity > 0);
    if (refundable.length === 1) {
      setRefundSelection({ [refundable[0].order_item_id]: refundable[0].refundable_quantity });
    } else {
      setRefundSelection({});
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
      initRefundSelection(data.order);
    } catch (err) {
      setTrackedOrder(null);
      setRefundSelection({});
      setBanner({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const canRefundOrder =
    trackedOrder && (trackedOrder.status === 'PAID' || trackedOrder.status === 'PARTIALLY_REFUNDED');

  const refundableItems = (trackedOrder?.items || []).filter((item) => item.refundable_quantity > 0);

  const selectedRefundItems = (trackedOrder?.items || [])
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
      if (next[item.order_item_id]) {
        delete next[item.order_item_id];
      } else {
        next[item.order_item_id] = item.refundable_quantity;
      }
      return next;
    });
  };

  const updateRefundItemQty = (item, rawQty) => {
    const parsed = Number(rawQty);
    if (!Number.isInteger(parsed)) return;
    setRefundSelection((prev) => {
      const next = { ...prev };
      const clamped = Math.max(1, Math.min(item.refundable_quantity, parsed));
      next[item.order_item_id] = clamped;
      return next;
    });
  };

  const selectAllRefundable = () => {
    const next = {};
    for (const item of refundableItems) {
      next[item.order_item_id] = item.refundable_quantity;
    }
    setRefundSelection(next);
  };

  // Upload optional proof image to Cloudinary -> Trigger Partial or Full Refund
  const handleRefund = async (e) => {
    e.preventDefault();
    if (!trackedOrder || selectedRefundItems.length === 0) return;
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
      if (!refRes.ok) throw new Error(refData.error || 'Refund failed');

      setBanner({
        type: 'success',
        text: `Refund ${refData.refund.razorpay_refund_id} (${formatINR(refData.refund.amount_paise)}) processed! Status: ${refData.order_status}. Stock restored & WhatsApp alert sent.`,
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

  const handleUserUpdated = (updatedUser) => {
    setCurrentUser(updatedUser);
    setCustomerName(updatedUser.name);
    if (updatedUser.phone) setCustomerPhone(updatedUser.phone);
  };

  const handleAuthSuccess = (user, token, message) => {
    setAuthToken(token);
    setCurrentUser(user);
    setCustomerName(user.name);
    if (user.phone) setCustomerPhone(user.phone);
    try {
      localStorage.setItem('auth_token', token);
    } catch {
      // Ignore storage errors
    }
    setBanner({ type: 'success', text: message || `Welcome, ${user.name}!` });
    setTab('store');
  };

  const handleLogout = () => {
    setAuthToken('');
    setCurrentUser(null);
    setMyOrders([]);
    setCart({});
    setLastPurchasedOrder('');
    setLookupOrderNum('');
    setTrackedOrder(null);
    setRefundSelection({});
    setCustomerName('');
    setCustomerPhone('');
    setUserMenuOpen(false);
    try {
      localStorage.removeItem('auth_token');
    } catch {
      // Ignore storage errors
    }
    setBanner({ type: 'warn', text: 'Logged out.' });
    if (tab !== 'store' && tab !== 'track') setTab('store');
  };

  const switchTab = (nextTab) => {
    setBanner(null);
    setUserMenuOpen(false);
    setTab(nextTab);
  };

  const toggleUserMenu = () => {
    setUserMenuOpen((prev) => {
      const next = !prev;
      if (next && userMenuRef.current) {
        const rect = userMenuRef.current.getBoundingClientRect();
        const shouldAlignLeft = rect.right < 210 && window.innerWidth - rect.left >= rect.right;
        setUserMenuAlign(shouldAlignLeft ? 'left' : 'right');
      }
      return next;
    });
  };

  const openOrderInRefundTab = (orderNumber) => {
    setBanner(null);
    setUserMenuOpen(false);
    setLookupOrderNum(orderNumber);
    if (currentUser) {
      refreshMyOrders();
      setTab('orders');
    } else {
      setTab('track');
      fetchOrderDetails(orderNumber);
    }
  };

  const handleDownloadInvoice = async (orderNumber) => {
    setBusy(true);
    try {
      const result = await downloadOrderInvoice(API, orderNumber);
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

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredProducts = filterAndSortProducts(products, {
    searchQuery,
    priceSort,
    inStockOnly,
  });

  const hasActiveFilters = Boolean(normalizedSearch || priceSort !== 'default' || inStockOnly);

  const resetStorefrontFilters = () => {
    setSearchQuery('');
    setPriceSort('default');
    setInStockOnly(false);
  };

  return (
    <div className="container">
      <header className="topbar">
        <div>
          <h1>Fitness products for Healthy & well built body</h1>
        </div>
        <nav className="tabs">
          <button className={tab === 'store' ? 'active' : ''} onClick={() => switchTab('store')}>
            Storefront ({totalCartCount})
          </button>
          {!currentUser && (
            <button className={tab === 'track' ? 'active' : ''} onClick={() => switchTab('track')}>
              Track & Refund
            </button>
          )}
          {isAdminUser && (
            <button
              className={tab === 'admin' ? 'active' : ''}
              onClick={() => switchTab('admin')}
            >
              Admin Dashboard
            </button>
          )}
          {currentUser ? (
            <div className="user-menu-wrap" ref={userMenuRef}>
              <button
                type="button"
                className={`user-menu-trigger ${userMenuOpen ? 'active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={toggleUserMenu}
              >
                <span>Hi, {currentUser.name.split(' ')[0]}</span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              </button>

              {userMenuOpen && (
                <div
                  className={`user-menu-dropdown ${userMenuAlign === 'left' ? 'align-left' : ''}`}
                  role="menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={tab === 'profile' ? 'active-item' : ''}
                    onClick={() => switchTab('profile')}
                  >
                    Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={tab === 'address' ? 'active-item' : ''}
                    onClick={() => switchTab('address')}
                  >
                    Address
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={tab === 'orders' ? 'active-item' : ''}
                    onClick={() => switchTab('orders')}
                  >
                    Orders
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={tab === 'cart' ? 'active-item' : ''}
                    onClick={() => switchTab('cart')}
                  >
                    Cart ({totalCartCount})
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={tab === 'password-reset' ? 'active-item' : ''}
                    onClick={() => switchTab('password-reset')}
                  >
                    Password Reset
                  </button>
                  <div className="user-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="logout-item"
                    onClick={handleLogout}
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              className={tab === 'auth' ? 'active' : ''}
              onClick={() => switchTab('auth')}
            >
              Login / Sign Up
            </button>
          )}
          <button
            type="button"
            className="theme-toggle-btn"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setDarkMode((prev) => !prev)}
          >
            {darkMode ? (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" />
                <path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" />
                <path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" />
                <path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" />
                <path d="m19.07 4.93-1.41 1.41" />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
        </nav>
      </header>

      {banner && (
        <div key={bannerId} className={`banner ${banner.type}`} role="status" aria-live="polite">
          <span className="banner-text">{banner.text}</span>
          <button
            type="button"
            className="banner-close"
            aria-label="Dismiss message"
            onClick={() => setBanner(null)}
          >
            ×
          </button>
        </div>
      )}

      {tab === 'store' && (
        <div className="storefront-layout">
          <aside className="filter-pane" aria-label="Product filters">
            <div className="admin-header">
              <h3>Filters</h3>
              {hasActiveFilters && (
                <button type="button" className="link-btn" onClick={resetStorefrontFilters}>
                  Reset
                </button>
              )}
            </div>

            <div className="filter-group">
              <div className="filter-group-title">Sort by Price</div>
              <label className="filter-option">
                <input
                  type="radio"
                  name="priceSort"
                  checked={priceSort === 'default'}
                  onChange={() => setPriceSort('default')}
                />
                <span>Featured Order</span>
              </label>
              <label className="filter-option">
                <input
                  type="radio"
                  name="priceSort"
                  checked={priceSort === 'low-to-high'}
                  onChange={() => setPriceSort('low-to-high')}
                />
                <span>Price: Low to High</span>
              </label>
              <label className="filter-option">
                <input
                  type="radio"
                  name="priceSort"
                  checked={priceSort === 'high-to-low'}
                  onChange={() => setPriceSort('high-to-low')}
                />
                <span>Price: High to Low</span>
              </label>
            </div>

            <div className="filter-group">
              <div className="filter-group-title">Availability</div>
              <label className="filter-option">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                />
                <span>In stock only</span>
              </label>
            </div>
          </aside>

          <div className="catalog-column">
            <div className="product-search-bar">
              <input
                type="search"
                aria-label="Search products by name"
                placeholder="Search products by name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="small-btn"
                  onClick={() => setSearchQuery('')}
                >
                  Clear
                </button>
              )}
              <span className="refund-item-meta">
                {filteredProducts.length} of {products.length}
              </span>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="panel">
                <p className="refund-item-meta">
                  No products match your search{hasActiveFilters ? ' or selected filters' : ''}.
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="small-btn"
                    style={{ marginTop: '10px' }}
                    onClick={resetStorefrontFilters}
                  >
                    Clear search & filters
                  </button>
                )}
              </div>
            ) : (
              <section className="grid">
                {filteredProducts.map((p) => {
                  const qty = cart[p.id] || 0;
                  const soldOut = p.stock_qty === 0;
                  return (
                    <div key={p.id} className="card">
                      <img src={p.image_url} alt={p.name} />
                      <div className="card-body">
                        <span className="sku">{p.sku}</span>
                        <h3>{p.name}</h3>
                        <ProductDescription description={p.description} />
                        <div className="meta">
                          <strong>{formatINR(p.price_paise)}</strong>
                          <span className={soldOut ? 'out' : 'in'}>
                            {soldOut ? 'Out of Stock' : `${p.stock_qty} in stock`}
                          </span>
                        </div>
                        <div className="qty-controls">
                          <button
                            disabled={qty === 0}
                            onClick={() => updateCartQty(p.id, -1, p.stock_qty)}
                          >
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
            )}

            {isAndroidApp && (
              <div className="android-proceed-bar">
                <div className="android-proceed-summary">
                  <span>
                    {totalCartCount} {totalCartCount === 1 ? 'item' : 'items'}
                  </span>
                  <strong>{formatINR(cartTotalPaise)}</strong>
                </div>
                <button
                  type="button"
                  className="primary-btn android-proceed-btn"
                  disabled={totalCartCount === 0}
                  onClick={scrollToCheckout}
                >
                  Proceed to Buy
                </button>
              </div>
            )}
          </div>

          <aside ref={checkoutBoxRef} className="checkout-box">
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
            {lastPurchasedOrder && (
              <div className="auth-inline-info" style={{ marginTop: '14px', marginBottom: 0 }}>
                <div>
                  Last order: <strong>{lastPurchasedOrder}</strong>
                </div>
                <button
                  type="button"
                  className="small-btn invoice-btn"
                  style={{ marginTop: '8px' }}
                  disabled={busy}
                  onClick={() => handleDownloadInvoice(lastPurchasedOrder)}
                >
                  Download Invoice (PDF)
                </button>
              </div>
            )}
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

          {currentUser && myOrders.length > 0 && (
            <div className="my-orders-bar">
              <span className="refund-item-meta">Your recent orders:</span>
              <div className="my-orders-chips">
                {myOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="small-btn"
                    onClick={() => {
                      setLookupOrderNum(o.order_number);
                      fetchOrderDetails(o.order_number);
                    }}
                  >
                    {o.order_number} · {formatINR(o.total_paise)} ({o.status})
                  </button>
                ))}
              </div>
            </div>
          )}

          {trackedOrder && (
            <div className="order-card">
              <div className="admin-header">
                <p style={{ margin: 0 }}>
                  <strong>Order:</strong> {trackedOrder.order_number} |{' '}
                  <span className={`status ${trackedOrder.status}`}>{trackedOrder.status}</span>
                </p>
                {(trackedOrder.status === 'PAID' ||
                  trackedOrder.status === 'PARTIALLY_REFUNDED' ||
                  trackedOrder.status === 'REFUNDED') && (
                  <button
                    type="button"
                    className="small-btn invoice-btn"
                    disabled={busy}
                    onClick={() => handleDownloadInvoice(trackedOrder.order_number)}
                  >
                    Download Invoice (PDF)
                  </button>
                )}
              </div>
              <p>
                <strong>Customer:</strong> {trackedOrder.customer_name} ({trackedOrder.customer_phone})
              </p>
              <p>
                <strong>Amount:</strong> {formatINR(trackedOrder.total_paise)}
                {trackedOrder.refunded_paise > 0 && (
                  <>
                    {' '}
                    | <strong>Refunded:</strong> {formatINR(trackedOrder.refunded_paise)} |{' '}
                    <strong>Remaining:</strong> {formatINR(trackedOrder.refundable_paise)}
                  </>
                )}{' '}
                | <strong>Placed:</strong> {formatIST(trackedOrder.created_at)}
              </p>

              {canRefundOrder && refundableItems.length > 0 ? (
                <form className="refund-form" onSubmit={handleRefund}>
                  <div className="refund-items-header">
                    <h3>Select Products to Refund</h3>
                    {refundableItems.length > 1 && (
                      <div className="refund-select-actions">
                        <button type="button" className="link-btn" onClick={selectAllRefundable}>
                          Select all
                        </button>
                        <button type="button" className="link-btn" onClick={() => setRefundSelection({})}>
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="refund-items-list">
                    {trackedOrder.items?.map((item) => {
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
                                {item.refunded_quantity > 0 && ` (${item.refunded_quantity} already refunded)`}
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
                  <button
                    type="submit"
                    className="danger-btn"
                    disabled={busy || selectedRefundItems.length === 0}
                  >
                    {busy
                      ? 'Uploading & Refunding...'
                      : selectedRefundItems.length === 0
                        ? 'Select product(s) to refund'
                        : `Refund ${formatINR(selectedRefundPaise)}`}
                  </button>
                </form>
              ) : (
                <ul>
                  {trackedOrder.items?.map((item, idx) => (
                    <li key={item.order_item_id || idx}>
                      {item.name} × {item.quantity} ({formatINR(item.unit_price_paise * item.quantity)})
                      {item.refunded_quantity > 0 && ` — ${item.refunded_quantity} refunded`}
                    </li>
                  ))}
                </ul>
              )}

              {trackedOrder.refunds?.length > 0 && (
                <div className="refund-history">
                  <h3>Refund History</h3>
                  {trackedOrder.refunds.map((ref) => (
                    <div key={ref.id} className="refund-history-item">
                      <div>
                        <strong>{ref.razorpay_refund_id}</strong> — {formatINR(ref.amount_paise)} ({ref.status}) ·{' '}
                        {formatIST(ref.created_at)}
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
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'auth' && (
        <AuthPage
          apiBase={API}
          onAuthSuccess={handleAuthSuccess}
          setBanner={setBanner}
        />
      )}

      {tab === 'profile' && currentUser && (
        <ProfileView
          apiBase={API}
          authToken={authToken}
          currentUser={currentUser}
          onUserUpdated={handleUserUpdated}
          setBanner={setBanner}
        />
      )}

      {tab === 'address' && currentUser && (
        <AddressView
          apiBase={API}
          authToken={authToken}
          currentUser={currentUser}
          onUserUpdated={handleUserUpdated}
          setBanner={setBanner}
        />
      )}

      {tab === 'orders' && currentUser && (
        <OrdersView
          apiBase={API}
          myOrders={myOrders}
          onOrdersRefresh={refreshMyOrders}
          onProductsChanged={loadProducts}
          setBanner={setBanner}
          initialOrderNumber={lookupOrderNum}
          lastPurchasedOrder={lastPurchasedOrder}
        />
      )}

      {tab === 'cart' && currentUser && (
        <CartView
          products={products}
          cartItems={cartItems}
          cartTotalPaise={cartTotalPaise}
          updateCartQty={updateCartQty}
          customerName={customerName}
          setCustomerName={setCustomerName}
          customerPhone={customerPhone}
          setCustomerPhone={setCustomerPhone}
          currentUser={currentUser}
          onCheckout={handleCheckout}
          onBrowseStorefront={() => switchTab('store')}
          onGoToAddress={() => switchTab('address')}
          busy={busy}
        />
      )}

      {tab === 'password-reset' && currentUser && (
        <PasswordResetView
          apiBase={API}
          authToken={authToken}
          currentUser={currentUser}
          setBanner={setBanner}
        />
      )}

      {tab === 'admin' && isAdminUser && (
        <AdminDashboard
          apiBase={API}
          authToken={authToken}
          onProductsChanged={loadProducts}
          onOpenOrderInRefund={openOrderInRefundTab}
          setBanner={setBanner}
        />
      )}
    </div>
  );
}