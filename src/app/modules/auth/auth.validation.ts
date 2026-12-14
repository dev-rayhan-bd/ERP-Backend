import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(2, 'Email or username is required'),
    password: z.string().min(4, 'Password is required'),
  }),
});

export const requestOtpSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(2, 'Email or username is required'),
    purpose: z.enum(['LOGIN_2FA', 'PASSWORD_RESET', 'EMAIL_VERIFY']).default('LOGIN_2FA'),
  }),
});

export const verifyOtpSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(2, 'Email or username is required'),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
    purpose: z.enum(['LOGIN_2FA', 'PASSWORD_RESET', 'EMAIL_VERIFY']).default('LOGIN_2FA'),
  }),
});

export const resetPasswordWithOtpSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(2),
    otp: z.string().trim().regex(/^\d{6}$/),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Password must contain an uppercase letter')
      .regex(/[0-9]/, 'Password must contain a number'),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Password must contain an uppercase letter')
      .regex(/[0-9]/, 'Password must contain a number'),
  }),
});

export const createUserSchema = z.object({
  body: z.object({
    username: z.string().trim().min(3).max(40),
    email: z.string().trim().email(),
    name: z.string().trim().min(2).max(100),
    password: z.string().min(8),
    role: z.string().trim().min(2).max(40),
    roleName: z.string().trim().min(2).optional(),
    factory: z.string().trim().min(2).optional(),
    twoFactorEnabled: z.boolean().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    role: z.string().trim().min(2).max(40).optional(),
    roleName: z.string().trim().min(2).optional(),
    factory: z.string().trim().min(2).optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(8).optional(),
  }),
});
