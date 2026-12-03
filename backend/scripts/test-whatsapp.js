import dotenv from 'dotenv';

dotenv.config({ path: '../.env' });

const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
const token = process.env.WHATSAPP_TOKEN;
const recipient = process.env.WHATSAPP_TEST_RECIPIENT;

try {
  const response = await fetch(
    `https://graph.facebook.com/v25.0/${phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'template',
        template: {
          name: 'hello_world',
          language: { code: 'en_US' },
        },
      }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error('WHATSAPP FAILED:', data);
  } else {
    console.log('WHATSAPP SENT:', data);
  }
} catch (err) {
  console.error('REQUEST ERROR:', err.message);
}