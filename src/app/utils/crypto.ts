import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { config } from '@/app/config';

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, config.security.bcryptSaltRounds);
}

export async function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP.
 */
export function generateOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

/**
 * Hashes an OTP with HMAC-SHA256 using server OTP_SECRET (plus optional salt/userId)
 * so raw OTPs are never stored in the database.
 */
export function hashOtp(otp: string, context = ''): string {
  return crypto
    .createHmac('sha256', config.security.otpSecret)
    .update(`${context}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(otp: string, storedHash: string, context = ''): boolean {
  const computed = hashOtp(otp, context);
  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Hashes opaque tokens (e.g. refresh tokens) with SHA-256 for safe DB storage.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
