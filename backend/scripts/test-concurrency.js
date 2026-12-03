import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const BASE_URL = 'http://localhost:5000';

// 1. Set Product #3 stock to exactly 1 via Admin PATCH
await fetch(`${BASE_URL}/api/products/3`, {
  method: 'PATCH',
  headers: {
    'x-admin-key': process.env.ADMIN_API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ stock_qty: 1 }),
});

const placeOrder = (buyerName) =>
  fetch(`${BASE_URL}/api/orders/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customer_name: buyerName,
      customer_phone: '918825508918',
      items: [{ product_id: 3, quantity: 1 }],
    }),
  }).then(async (res) => ({
    buyer: buyerName,
    status: res.status,
    body: await res.json(),
  }));

// 2. Fire two simultaneous checkout requests for that single remaining item
console.log('Firing two concurrent checkout requests for 1 unit in stock...');
const results = await Promise.all([placeOrder('Buyer A'), placeOrder('Buyer B')]);

console.dir(results, { depth: null });

// 3. Verify final stock in catalog is 0 (never -1)
const catalog = await fetch(`${BASE_URL}/api/products`).then((r) => r.json());
const product3 = catalog.products.find((p) => p.id === 3);
console.log('Final stock_qty for Product #3:', product3.stock_qty);