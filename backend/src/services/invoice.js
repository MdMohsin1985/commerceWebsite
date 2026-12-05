import PDFDocument from 'pdfkit';

function formatRs(paise) {
  return `Rs. ${(paise / 100).toFixed(2)}`;
}

function formatIstDate(iso) {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/**
 * Generates a PDF invoice buffer for an order, including line items,
 * captured Razorpay payment reference, and any processed refunds.
 */
export function buildInvoicePdfBuffer({ order, payment, customerAccount }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;

    // Header
    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#0f172a')
      .text('Fitness Products Store', left, 48);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#475569')
      .text('Fitness products for Healthy & well built body', left, 72);

    doc
      .font('Helvetica-Bold')
      .fontSize(16)
      .fillColor('#2563eb')
      .text('INVOICE', left, 48, { width: pageWidth, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#334155')
      .text(`Invoice #: INV-${order.order_number}`, left, 68, { width: pageWidth, align: 'right' })
      .text(`Date: ${formatIstDate(order.created_at)}`, left, 82, { width: pageWidth, align: 'right' });

    doc
      .moveTo(left, 108)
      .lineTo(left + pageWidth, 108)
      .strokeColor('#cbd5e1')
      .lineWidth(1)
      .stroke();

    // Order & Customer Details
    let y = 124;
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('Billed To', left, y);
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0f172a')
      .text('Order Details', left + 270, y);

    y += 16;
    doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
    doc.text(order.customer_name, left, y);
    doc.text(`Order #: ${order.order_number}`, left + 270, y);

    y += 14;
    doc.text(`Phone: ${order.customer_phone}`, left, y);
    doc.text(`Status: ${order.status}`, left + 270, y);

    let billY = y + 14;
    let ordY = y + 14;

    if (customerAccount?.email) {
      doc.text(`Email: ${customerAccount.email}`, left, billY);
      billY += 14;
    }

    if (customerAccount?.address_line1) {
      const addressParts = [
        customerAccount.address_line1,
        customerAccount.address_line2,
        `${customerAccount.city || ''}, ${customerAccount.state || ''} - ${customerAccount.postal_code || ''}`,
        customerAccount.country,
      ]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean);

      for (const line of addressParts) {
        doc.text(line, left, billY, { width: 250 });
        billY += 14;
      }
    }

    if (order.razorpay_order_id) {
      doc.text(`Razorpay Order: ${order.razorpay_order_id}`, left + 270, ordY);
      ordY += 14;
    }
    if (payment?.razorpay_payment_id) {
      doc.text(`Payment ID: ${payment.razorpay_payment_id}`, left + 270, ordY);
      ordY += 14;
    }

    y = Math.max(billY, ordY) + 18;

    // Items Table Header
    doc.rect(left, y, pageWidth, 24).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a');
    doc.text('Item', left + 8, y + 7, { width: 210 });
    doc.text('SKU', left + 220, y + 7, { width: 85 });
    doc.text('Qty', left + 310, y + 7, { width: 40, align: 'right' });
    doc.text('Unit Price', left + 355, y + 7, { width: 70, align: 'right' });
    doc.text('Total', left + 430, y + 7, { width: 65, align: 'right' });

    y += 28;
    doc.font('Helvetica').fontSize(10).fillColor('#1e293b');

    for (const item of order.items || []) {
      const lineTotal = item.unit_price_paise * item.quantity;
      const itemLabel =
        item.refunded_quantity > 0
          ? `${item.name} (${item.refunded_quantity} refunded)`
          : item.name;

      doc.text(itemLabel, left + 8, y, { width: 205 });
      doc.text(item.sku || '-', left + 220, y, { width: 85 });
      doc.text(String(item.quantity), left + 310, y, { width: 40, align: 'right' });
      doc.text(formatRs(item.unit_price_paise), left + 355, y, { width: 70, align: 'right' });
      doc.text(formatRs(lineTotal), left + 430, y, { width: 65, align: 'right' });

      y += 22;
      doc
        .moveTo(left, y - 4)
        .lineTo(left + pageWidth, y - 4)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();
    }

    // Totals Summary
    y += 12;
    const summaryLeft = left + 290;
    const summaryLabelWidth = 120;
    const summaryValLeft = left + 415;
    const summaryValWidth = 80;

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a');
    doc.text('Order Total:', summaryLeft, y, { width: summaryLabelWidth, align: 'right' });
    doc.text(formatRs(order.total_paise), summaryValLeft, y, {
      width: summaryValWidth,
      align: 'right',
    });

    if (order.refunded_paise > 0) {
      y += 18;
      doc.font('Helvetica').fontSize(10).fillColor('#b91c1c');
      doc.text('Refunded:', summaryLeft, y, { width: summaryLabelWidth, align: 'right' });
      doc.text(`-${formatRs(order.refunded_paise)}`, summaryValLeft, y, {
        width: summaryValWidth,
        align: 'right',
      });

      y += 18;
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a');
      doc.text('Net Paid:', summaryLeft, y, { width: summaryLabelWidth, align: 'right' });
      doc.text(formatRs(Math.max(0, order.total_paise - order.refunded_paise)), summaryValLeft, y, {
        width: summaryValWidth,
        align: 'right',
      });
    }

    // Refund history notes if any
    if (order.refunds?.length > 0) {
      y += 34;
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Refund Transactions', left, y);
      y += 14;
      doc.font('Helvetica').fontSize(9).fillColor('#475569');
      for (const ref of order.refunds) {
        doc.text(
          `${ref.razorpay_refund_id} | ${formatRs(ref.amount_paise)} | ${ref.status} | ${formatIstDate(ref.created_at)} | ${ref.reason}`,
          left,
          y,
          { width: pageWidth }
        );
        y += 14;
      }
    }

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#64748b')
      .text(
        'Thank you for your purchase! This is a computer-generated invoice.',
        left,
        doc.page.height - 70,
        { width: pageWidth, align: 'center' }
      );

    doc.end();
  });
}
