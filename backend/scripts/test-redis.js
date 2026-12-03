import dotenv from 'dotenv';
import Redis from 'ioredis';

dotenv.config({ path: '../.env' });

const redis = new Redis(process.env.REDIS_URL);

try {
  // Store a key that auto-deletes after 10 seconds
  await redis.set('poc:greeting', 'Hello Mohsin!', 'EX', 10);
  
  const value = await redis.get('poc:greeting');
  const ttl = await redis.ttl('poc:greeting');
  
  console.log('REDIS CONNECTED:', { value, expires_in_seconds: ttl });
} catch (err) {
  console.error('REDIS FAILED:', err.message);
} finally {
  redis.disconnect();
}