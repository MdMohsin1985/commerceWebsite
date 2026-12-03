INSERT INTO products (sku, name, description, price_paise, stock_qty, image_url)
VALUES
  (
    'POC-STICKER-01',
    'Developer Holographic Sticker',
    'Limited-edition PoC sticker for testing real ₹1 UPI checkout and instant refunds.',
    100, -- ₹1.00
    50,
    'https://res.cloudinary.com/dmy0dsjr/image/upload/v1796199633/Screenshot_2026-12-02_134949.png'
  ),
  (
    'POC-CHAI-02',
    'Filter Coffee Digital Voucher',
    'Test item priced at ₹2.00 for multi-item cart math and partial/full refund flows.',
    200, -- ₹2.00
    25,
    'https://res.cloudinary.com/demo/image/upload/coffee_cup.jpg'
  ),
  (
    'POC-OUTOFSTOCK-03',
    'Sold-Out Prototype Badge',
    'Zero-stock item used to test oversell protection and row-level locking.',
    100, -- ₹1.00
    0,
    'https://res.cloudinary.com/demo/image/upload/sample.jpg'
  )
ON CONFLICT (sku) DO NOTHING;