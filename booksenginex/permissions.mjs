export const bookPermissions = { read: 1, pdf: 2, offline: 4 };
export const bookIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function hasBookPermission(mask, key) {
  return (mask & bookPermissions[key]) !== 0;
}

export function bookPurchasePrice(book) {
  return book.reading_access === 'restricted' && book.sale_price_paise > 0 ? book.sale_price_paise : null;
}
