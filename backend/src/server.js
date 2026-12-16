import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { pool } from './config/db.js';
import { redis } from './config/redis.js';
import productRoutes from './routes/products.js';
import orderRoutes from './routes/orders.js';
import webhookRoutes from './routes/webhooks.js';
import uploadRoutes from './routes/upload.js';
import authRoutes from './routes/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const app = express();
const PORT = process.env.PORT || 5000;

// Security & parsing middleware
app.use(helmet());
app.use(cors());
// Mount raw body parser for Razorpay webhooks BEFORE express.json()
app.use('/api/webhooks', express.raw({ type: 'application/json' }), webhookRoutes);
app.use(express.json());

// Basic rate limiter (100 req / min per IP)
app.use('/api', rateLimit({ windowMs: 60 * 1000, max: 100 }));

// Health check
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    const pong = await redis.ping();
    res.json({ status: 'ok', postgres: 'connected', redis: pong });
  } catch (err) {
    res.status(503).json({ status: 'degraded', error: err.message });
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/upload', uploadRoutes);
// Centralized error handler (surfaces Multer, HTTP, and PostgreSQL CHECK errors cleanly)
app.use((err, req, res, next) => {
  const detailMessage = err?.error?.description || err?.message || String(err);
  console.error('API Error:', detailMessage);

  if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Uploaded image is too large (max 10 MB).' });
    }
    return res.status(400).json({ error: err.message || 'Invalid file upload' });
  }

  if (err?.code === '23514') {
    return res.status(400).json({ error: 'Database constraint violation', detail: err.constraint });
  }

  const statusCode = err?.status || err?.statusCode;
  if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 500) {
    return res.status(statusCode).json({ error: detailMessage });
  }

  if (statusCode === 502) {
    return res.status(502).json({ error: detailMessage });
  }

  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});