import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: '../.env' });

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

try {
  const res = await pool.query('SELECT NOW() AS current_time, current_database() AS db_name;');
  console.log('DATABASE CONNECTED:', res.rows[0]);
} catch (err) {
  console.error('CONNECTION FAILED:', err.message);
} finally {
  await pool.end();
}