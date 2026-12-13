/**
 * Filters active storefront products by partial name search and stock availability,
 * then sorts by price without mutating the input array.
 */
export function filterAndSortProducts(
  products,
  { searchQuery = '', priceSort = 'default', inStockOnly = false } = {}
) {
  const normalizedSearch = typeof searchQuery === 'string' ? searchQuery.trim().toLowerCase() : '';

  return (Array.isArray(products) ? products : [])
    .filter((p) => {
      if (inStockOnly && p.stock_qty <= 0) return false;
      if (normalizedSearch && !String(p.name || '').toLowerCase().includes(normalizedSearch)) {
        return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (priceSort === 'low-to-high') return a.price_paise - b.price_paise;
      if (priceSort === 'high-to-low') return b.price_paise - a.price_paise;
      return 0;
    });
}
