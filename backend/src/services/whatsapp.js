import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const GRAPH_VERSION = 'v25.0';

export async function sendOrderConfirmationWhatsApp({ phone, customerName, orderNumber, amountPaise }) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_TOKEN;

  if (!phoneNumberId || !token) {
    console.warn('WhatsApp credentials missing; skipping notification.');
    return { skipped: true };
  }

  const amountInr = (amountPaise / 100).toFixed(2);
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`;

  try {
    // 1. Send pre-approved template (works anytime, even outside 24h user reply window)
    const templateRes = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'template',
        template: {
          name: 'hello_world',
          language: { code: 'en_US' },
        },
      }),
    });

    const templateData = await templateRes.json();

    // 2. Also attempt a detailed text receipt (succeeds if recipient messaged the test number within 24h)
    const textRes = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: {
          body: `Hi ${customerName}, your order ${orderNumber} for ₹${amountInr} is CONFIRMED! Thank you for shopping with us.`,
        },
      }),
    });

    const textData = await textRes.json();

    if (!templateRes.ok) {
      console.error('WhatsApp API error:', templateData);
      return { sent: false, error: templateData };
    }

    console.log(`WhatsApp alert sent to ${phone} for ${orderNumber}`);
    return { sent: true, template: templateData, text: textData };
  } catch (err) {
    console.error('WhatsApp network error:', err.message);
    return { sent: false, error: err.message };
  }
}

export async function sendRefundConfirmationWhatsApp({ phone, customerName, orderNumber, amountPaise, refundId }) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_TOKEN;

  if (!phoneNumberId || !token) return { skipped: true };

  const amountInr = (amountPaise / 100).toFixed(2);
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: {
          body: `Hi ${customerName}, your refund of ₹${amountInr} for order ${orderNumber} (Ref: ${refundId}) has been initiated.`,
        },
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      console.error('WhatsApp Refund API error:', data);
      return { sent: false, error: data };
    }

    console.log(`WhatsApp refund alert sent to ${phone} for ${orderNumber}`);
    return { sent: true, data };
  } catch (err) {
    console.error('WhatsApp refund network error:', err.message);
    return { sent: false, error: err.message };
  }
}