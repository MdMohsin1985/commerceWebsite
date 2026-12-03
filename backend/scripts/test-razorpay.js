import dotenv from 'dotenv';
import Razorpay from 'razorpay';

dotenv.config({ path: '../.env' });

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

try {
  // Create a ₹1 (100 paise) test order
  const order = await razorpay.orders.create({
    amount: 100,
    currency: 'INR',
    receipt: `rcpt_poc_${Date.now()}`,
  });

  console.log('RAZORPAY CONNECTED:', {
    order_id: order.id,
    amount_in_paise: order.amount,
    currency: order.currency,
    status: order.status,
  });
} catch (err) {
  console.error('RAZORPAY FAILED:', err);
}