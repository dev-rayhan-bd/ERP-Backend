import {
  comparePassword,
  generateOtp,
  hashOtp,
  hashPassword,
  hashToken,
  verifyOtpHash,
} from '@/app/utils/crypto';

describe('Crypto Utils (bcrypt & hashed OTP)', () => {
  it('hashes and verifies passwords with bcrypt', async () => {
    const hash = await hashPassword('Enterprise@2026');
    expect(hash).not.toBe('Enterprise@2026');
    expect(hash.startsWith('$2')).toBe(true);
    await expect(comparePassword('Enterprise@2026', hash)).resolves.toBe(true);
    await expect(comparePassword('WrongPassword', hash)).resolves.toBe(false);
  });

  it('generates 6-digit OTP and verifies HMAC hash in constant time', () => {
    const otp = generateOtp(6);
    expect(otp).toMatch(/^\d{6}$/);

    const stored = hashOtp(otp, 'user-1:LOGIN_2FA');
    expect(stored).not.toContain(otp);
    expect(verifyOtpHash(otp, stored, 'user-1:LOGIN_2FA')).toBe(true);
    expect(verifyOtpHash('000000', stored, 'user-1:LOGIN_2FA')).toBe(false);
    expect(verifyOtpHash(otp, stored, 'user-2:LOGIN_2FA')).toBe(false);
  });

  it('hashes opaque tokens deterministically with SHA-256', () => {
    const a = hashToken('token-abc');
    const b = hashToken('token-abc');
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });
});
