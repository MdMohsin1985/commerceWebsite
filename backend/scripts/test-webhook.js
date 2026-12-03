import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const BASE_URL = 'http://localhost:5000';

// 1. Create a fresh ₹1 order
const createRes = await fetch(`${BASE_URL}/api/orders/create`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    customer_name: 'Mohsin',
    customer_phone: process.env.WHATSAPP_TEST_RECIPIENT,
    items: [{ product_id: 1, quantity: 1 }],
  }),
}).then((r) => r.json());

const { order_number, razorpay_order_id, total_paise } = createRes.order;
const fakePaymentId = `pay_test_${Date.now()}`;

const webhookPayload = JSON.stringify({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id: fakePaymentId,
        order_id: razorpay_order_id,
        amount: total_paise,
        currency: 'INR',
        status: 'captured',
      },
    },
  },
});

const validSignature = crypto
  .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
  .update(webhookPayload)
  .digest('hex');

// 2. Test rejected invalid signature
const badRes = await fetch(`${BASE_URL}/api/webhooks/razorpay`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'tampered_sig' },
  body: webhookPayload,
});
console.log('1. Tampered signature status (expect 401):', badRes.status);

// 3. First valid webhook delivery -> marks PAID + sends WhatsApp
const firstRes = await fetch(`${BASE_URL}/api/webhooks/razorpay`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': validSignature },
  body: webhookPayload,
}).then((r) => r.json());
console.log('2. First valid webhook response:', firstRes);

// 4. Duplicate webhook retry -> must return already_processed (no duplicate WhatsApp!)
const retryRes = await fetch(`${BASE_URL}/api/webhooks/razorpay`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': validSignature },
  body: webhookPayload,
}).then((r) => r.json());
console.log('3. Duplicate webhook retry response:', retryRes);

// 5. Verify order status in DB is now PAID
const orderCheck = await fetch(`${BASE_URL}/api/orders/${order_number}`).then((r) => r.json());
console.log('4. Final DB Order Status:', orderCheck.order.status);