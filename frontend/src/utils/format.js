export const formatINR = (paise) => `₹${(paise / 100).toFixed(2)}`;

export const formatIST = (iso) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
