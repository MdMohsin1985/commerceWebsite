import { redis } from './redis.js';

export const CATALOG_CACHE_KEY = 'catalog:products:active';
export const CATALOG_CACHE_TTL_SECONDS = 300;

export async function invalidateCatalogCache() {
  try {
    await redis.del(CATALOG_CACHE_KEY);
  } catch (err) {
    console.warn('Redis cache invalidation skipped:', err.message);
  }
}
