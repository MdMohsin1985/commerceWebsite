import { Capacitor } from '@capacitor/core';
import { Checkout } from 'capacitor-razorpay';

export async function openDualModeCheckout({
  keyId,
  amountPaise,
  currency = 'INR',
  razorpayOrderId,
  name = 'CommerceStore',
  description = 'Order Payment',
  customerName,
  customerPhone,
  customerEmail = '',
  onSuccess,
  onFailure,
}) {
  const options = {
    key: keyId,
    amount: String(amountPaise), // Stringified paise works reliably across both native Android and web
    currency,
    name,
    description,
    order_id: razorpayOrderId,
    prefill: {
      name: customerName,
      contact: customerPhone,
      email: customerEmail,
    },
    theme: {
      color: '#111827',
    },
  };

  if (Capacitor.isNativePlatform()) {
    try {
      const data = await Checkout.open(options);
      // Capacitor plugin returns data.response (may be an object or JSON string depending on plugin version)
      const paymentResponse =
        typeof data?.response === 'string'
          ? JSON.parse(data.response)
          : data?.response || data;

      await onSuccess(paymentResponse);
    } catch (error) {
      await onFailure?.(error);
    }
    return;
  }

  // Standard Web Browser Flow (Vercel)
  if (!window.Razorpay) {
    throw new Error('Razorpay web checkout script failed to load.');
  }

  const rzp = new window.Razorpay({
    ...options,
    handler: async (response) => {
      await onSuccess(response);
    },
    modal: {
      ondismiss: () => {
        onFailure?.(new Error('Payment cancelled by user'));
      },
    },
  });

  rzp.open();
}