import express from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const router = express.Router();

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

// Store upload in RAM (max 10 MB, images only)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isImageMime = typeof file.mimetype === 'string' && file.mimetype.startsWith('image/');
    const isImageExt = IMAGE_EXT_REGEX.test(file.originalname || '');
    if (isImageMime || isImageExt) return cb(null, true);
    const err = new Error('Only image files are allowed');
    err.status = 400;
    cb(err);
  },
});

// POST /api/upload — Upload image to Cloudinary and return secure_url
router.post('/', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided under field name "image"' });
    }

    const mime =
      req.file.mimetype && req.file.mimetype.startsWith('image/')
        ? req.file.mimetype
        : 'image/jpeg';
    const base64DataUri = `data:${mime};base64,${req.file.buffer.toString('base64')}`;

    const result = await cloudinary.uploader.upload(base64DataUri, {
      folder: 'commerce-poc',
    });

    return res.status(201).json({
      message: 'Image uploaded to Cloudinary',
      url: result.secure_url,
      public_id: result.public_id,
    });
  } catch (err) {
    err.status = err.http_code && err.http_code >= 400 && err.http_code < 500 ? err.http_code : 502;
    next(err);
  }
});

export default router;