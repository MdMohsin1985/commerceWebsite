import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { downloadOrderInvoice, formatINR, formatIST } from '../src/utils/format.js';

describe('format utilities', () => {
  const origFetch = global.fetch;
  const origDocument = global.document;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    global.fetch = origFetch;
    global.document = origDocument;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('formats paise into INR currency strings', () => {
    assert.equal(formatINR(0), '₹0.00');
    assert.equal(formatINR(100), '₹1.00');
    assert.equal(formatINR(1850), '₹18.50');
    assert.equal(formatINR(19999), '₹199.99');
  });

  it('formats ISO timestamps in Asia/Kolkata locale', () => {
    const formatted = formatIST('2026-12-06T12:00:00.000Z');
    assert.match(formatted, /6 Dec 2026/);
    assert.match(formatted, /5:30/);
  });

  it('downloads order invoice PDF and cleans up blob URL', async () => {
    let clicked = false;
    let removed = false;
    let revokedUrl = '';
    const appendedLinks = [];

    URL.createObjectURL = () => 'blob:mock-invoice-url';
    URL.revokeObjectURL = (url) => {
      revokedUrl = url;
    };

    global.document = {
      createElement(tag) {
        assert.equal(tag, 'a');
        return {
          href: '',
          download: '',
          click() {
            clicked = true;
          },
          remove() {
            removed = true;
          },
        };
      },
      body: {
        appendChild(el) {
          appendedLinks.push(el);
        },
      },
    };

    global.fetch = async (url) => {
      assert.equal(url, 'https://api.example.com/api/orders/ORD-123/invoice');
      return new Response(new Blob(['%PDF-1.3'], { type: 'application/pdf' }), { status: 200 });
    };

    await downloadOrderInvoice('https://api.example.com', 'ORD-123');
    assert.equal(appendedLinks.length, 1);
    assert.equal(appendedLinks[0].download, 'invoice-ORD-123.pdf');
    assert.equal(clicked, true);
    assert.equal(removed, true);
    assert.equal(revokedUrl, 'blob:mock-invoice-url');
  });

  it('throws readable errors when invoice download fails', async () => {
    global.fetch = async () =>
      new Response(JSON.stringify({ error: 'Order not found' }), { status: 404 });

    await assert.rejects(
      () => downloadOrderInvoice('https://api.example.com', 'ORD-MISSING'),
      /Order not found/
    );
  });
});
