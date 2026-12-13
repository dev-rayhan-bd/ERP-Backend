import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_UNPOOLED: z.string().optional(),

  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  JWT_ISSUER: z.string().default('regards-garments-erp'),
  JWT_AUDIENCE: z.string().default('regards-erp-clients'),

  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(8).max(14).default(12),
  OTP_SECRET: z.string().min(8).default('regards-erp-otp-secret'),
  OTP_EXPIRES_MINUTES: z.coerce.number().int().min(1).max(30).default(5),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),

  REDIS_URL: z.string().optional().default(''),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z
    .string()
    .optional()
    .default('RegardsGarmentsERP <regardstech.team@gmail.com>'),

  SUPER_ADMIN_EMAIL: z
    .string()
    .email()
    .optional()
    .default('regardstech.team@gmail.com'),
  SUPER_ADMIN_USERNAME: z.string().optional().default('SUPERADMIN'),
  SUPER_ADMIN_NAME: z.string().optional().default('Regards Tech Super Admin'),
  SUPER_ADMIN_PASSWORD: z.string().optional().default('ChangeMe@1234!'),

  STORAGE_PROVIDER: z.enum(['auto', 's3', 'cloudinary']).optional().default('auto'),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  AWS_REGION: z.string().optional().default('ap-southeast-1'),
  AWS_S3_BUCKET: z.string().optional().default(''),
  AWS_ACCESS_KEY_ID: z.string().optional().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    '[config] Invalid environment configuration:',
    parsed.error.flatten().fieldErrors
  );
  throw new Error('Invalid environment variables. Check backend/.env');
}

const raw = parsed.data;

export const config = {
  env: raw.NODE_ENV,
  isProd: raw.NODE_ENV === 'production',
  isTest: raw.NODE_ENV === 'test',
  port: raw.PORT,
  corsOrigins: raw.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  database: {
    url: raw.DATABASE_URL,
    unpooledUrl: raw.DATABASE_URL_UNPOOLED,
  },
  jwt: {
    accessSecret: raw.JWT_ACCESS_SECRET,
    refreshSecret: raw.JWT_REFRESH_SECRET,
    accessExpiresIn: raw.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: raw.JWT_REFRESH_EXPIRES_IN,
    issuer: raw.JWT_ISSUER,
    audience: raw.JWT_AUDIENCE,
  },
  security: {
    bcryptSaltRounds: raw.BCRYPT_SALT_ROUNDS,
    otpSecret: raw.OTP_SECRET,
    otpExpiresMinutes: raw.OTP_EXPIRES_MINUTES,
    otpMaxAttempts: raw.OTP_MAX_ATTEMPTS,
  },
  redis: {
    url: raw.REDIS_URL.trim(),
  },
  smtp: {
    host: raw.SMTP_HOST.trim(),
    port: raw.SMTP_PORT,
    secure: raw.SMTP_SECURE,
    user: raw.SMTP_USER.trim(),
    pass: raw.SMTP_PASS,
    from: raw.SMTP_FROM,
  },
  superAdmin: {
    email: raw.SUPER_ADMIN_EMAIL.toLowerCase(),
    username: raw.SUPER_ADMIN_USERNAME.toUpperCase(),
    name: raw.SUPER_ADMIN_NAME,
    password: raw.SUPER_ADMIN_PASSWORD,
  },
  storage: {
    provider: raw.STORAGE_PROVIDER,
    cloudinary: {
      cloudName: raw.CLOUDINARY_CLOUD_NAME.trim(),
      apiKey: raw.CLOUDINARY_API_KEY.trim(),
      apiSecret: raw.CLOUDINARY_API_SECRET.trim(),
    },
    s3: {
      region: raw.AWS_REGION.trim(),
      bucket: raw.AWS_S3_BUCKET.trim(),
      accessKeyId: raw.AWS_ACCESS_KEY_ID.trim(),
      secretAccessKey: raw.AWS_SECRET_ACCESS_KEY.trim(),
    },
  },
} as const;
