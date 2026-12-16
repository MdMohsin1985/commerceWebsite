import { Capacitor, registerPlugin } from '@capacitor/core';

const InvoiceDownloader = registerPlugin('InvoiceDownloader');

export const formatINR = (paise) => `₹${(paise / 100).toFixed(2)}`;

export const formatIST = (iso) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = dataUrl.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('Failed to encode PDF for native download'));
        return;
      }
      resolve(dataUrl.slice(commaIndex + 1));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read PDF blob'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadOrderInvoice(apiBase, orderNumber) {
  const filename = `invoice-${orderNumber}.pdf`;
  const res = await fetch(`${apiBase}/api/orders/${encodeURIComponent(orderNumber)}/invoice`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Failed to download invoice (HTTP ${res.status})`);
  }

  const blob = await res.blob();

  if (Capacitor.isNativePlatform()) {
    const base64 = await blobToBase64(blob);
    const saved = await InvoiceDownloader.savePdf({ filename, base64 });
    return {
      filename: saved?.filename || filename,
      location: saved?.location || `Downloads/${filename}`,
    };
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return { filename, location: filename };
}
