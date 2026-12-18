import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { NextFunction, Request, Response } from 'express';
import httpStatus from 'http-status';
import crypto from 'node:crypto';
import { config } from '@/app/config';
import { AppError } from '@/app/errors/AppError';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_MEDIA_DOC_EXTS = /\.(jpe?g|png|webp|gif|bmp|pdf|csv|xlsx|xls)$/i;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export const uploadImageMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new AppError(httpStatus.BAD_REQUEST, 'Only JPEG, PNG, and WEBP images are allowed'));
      return;
    }
    cb(null, true);
  },
}).single('image');

export const uploadMediaOrDocMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const isImageMime = file.mimetype.startsWith('image/');
    const isDocMime =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/csv' ||
      file.mimetype === 'application/vnd.ms-excel' ||
      file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (!isImageMime && !isDocMime && !ALLOWED_MEDIA_DOC_EXTS.test(file.originalname)) {
      cb(new AppError(httpStatus.BAD_REQUEST, 'Only Image, PDF, Excel (.xlsx/.xls), or CSV files are allowed'));
      return;
    }
    cb(null, true);
  },
}).single('image');

/**
 * Parses `req.body.data` JSON string from multipart/form-data (`image` + `data`).
 */
export function parseFormDataJson(req: Request, _res: Response, next: NextFunction): void {
  if (typeof req.body?.data === 'string') {
    try {
      req.body = JSON.parse(req.body.data);
    } catch {
      next(new AppError(httpStatus.BAD_REQUEST, 'Invalid JSON in form-data "data" field'));
      return;
    }
  }
  next();
}

function shouldUseS3(): boolean {
  const { provider, s3 } = config.storage;
  const hasS3Creds = Boolean(s3.bucket && s3.accessKeyId && s3.secretAccessKey);
  if (provider === 's3') return hasS3Creds;
  if (provider === 'cloudinary') return false;
  return hasS3Creds; // 'auto': use AWS S3 if configured, otherwise Cloudinary
}

export async function uploadImageToStorage(
  file: Express.Multer.File,
  folder = 'regards-erp'
): Promise<{ url: string; provider: 's3' | 'cloudinary' | 'fallback' }> {
  const nameExt = file.originalname.split('.').pop()?.toLowerCase();
  const ext = nameExt || file.mimetype.split('/')[1] || 'bin';
  const fileKey = `${folder}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  if (shouldUseS3()) {
    const { s3 } = config.storage;
    const client = new S3Client({
      region: s3.region,
      credentials: {
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
      },
    });

    await client.send(
      new PutObjectCommand({
        Bucket: s3.bucket,
        Key: fileKey,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
    );

    return {
      url: `https://${s3.bucket}.s3.${s3.region}.amazonaws.com/${fileKey}`,
      provider: 's3',
    };
  }

  const { cloudName, apiKey, apiSecret } = config.storage.cloudinary;
  if (cloudName && apiKey && apiSecret) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });

    const secureUrl = await new Promise<string>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: 'auto', use_filename: true, unique_filename: true },
        (err, result) => {
          if (err || !result?.secure_url) {
            reject(err || new Error('Cloudinary upload failed'));
            return;
          }
          resolve(result.secure_url);
        }
      );
      stream.end(file.buffer);
    });

    return { url: secureUrl, provider: 'cloudinary' };
  }

  // Safe dev/test fallback when neither S3 nor Cloudinary credentials are set
  return {
    url: `data:${file.mimetype};base64,${file.buffer.toString('base64').slice(0, 64)}...`,
    provider: 'fallback',
  };
}
