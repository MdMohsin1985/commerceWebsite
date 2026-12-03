import dotenv from 'dotenv';
import { v2 as cloudinary } from 'cloudinary';

dotenv.config({ path: '../.env' });

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

try {
  const result = await cloudinary.uploader.upload(
    'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    { folder: 'commerce-poc' }
  );

  console.log('CLOUDINARY CONNECTED:', {
    public_id: result.public_id,
    url: result.secure_url,
  });
} catch (err) {
  console.error('CLOUDINARY FAILED:', err.message);
}