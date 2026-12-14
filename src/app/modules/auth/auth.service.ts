import jwt, { SignOptions } from 'jsonwebtoken';
import httpStatus from 'http-status';
import { prisma } from '@/app/lib/prisma';
import { config } from '@/app/config';
import { AppError } from '@/app/errors/AppError';
import {
  comparePassword,
  generateOtp,
  hashOtp,
  hashPassword,
  hashToken,
  verifyOtpHash,
} from '@/app/utils/crypto';
import { enqueueAuditLog, enqueueEmail } from '@/app/lib/queue';
import { blacklistToken, getOrSetCache, invalidateCachePrefix } from '@/app/lib/redis';
import { QueryBuilder, QueryParams } from '@/app/builder/QueryBuilder';
import { ensureSuperAdmin } from '@/app/lib/bootstrap';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

function signTokens(user: {
  id: string;
  username: string;
  email: string;
  role: string;
  factory: string;
}): TokenPair {
  const payload = {
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    factory: user.factory,
  };

  const accessToken = jwt.sign(payload, config.jwt.accessSecret, {
    expiresIn: config.jwt.accessExpiresIn as SignOptions['expiresIn'],
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
  });

  const refreshToken = jwt.sign(
    { userId: user.id, type: 'refresh' },
    config.jwt.refreshSecret,
    {
      expiresIn: config.jwt.refreshExpiresIn as SignOptions['expiresIn'],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    }
  );

  return { accessToken, refreshToken };
}

async function issueSessionForUser(
  user: {
    id: string;
    username: string;
    email: string;
    name: string;
    role: string;
    roleName: string;
    factory: string;
    twoFactorEnabled: boolean;
  },
  meta: { ipAddress?: string; userAgent?: string }
) {
  const { accessToken, refreshToken } = signTokens(user);
  const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt: refreshExpiresAt,
    },
  });

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      role: user.role,
      roleName: user.roleName,
      factory: user.factory,
      twoFactorEnabled: user.twoFactorEnabled,
    },
  };
}

async function findUserByIdentifier(identifier: string) {
  return prisma.user.findFirst({
    where: {
      OR: [
        { email: { equals: identifier, mode: 'insensitive' } },
        { username: { equals: identifier, mode: 'insensitive' } },
      ],
    },
  });
}

async function createAndSendOtp(user: { id: string; email: string; name: string }, purpose: string) {
  const otp = generateOtp(6);
  const otpHash = hashOtp(otp, `${user.id}:${purpose}`);
  const expiresAt = new Date(Date.now() + config.security.otpExpiresMinutes * 60 * 1000);

  // Invalidate previous unconsumed OTPs for same user+purpose
  await prisma.otpToken.updateMany({
    where: { userId: user.id, purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  await prisma.otpToken.create({
    data: {
      userId: user.id,
      purpose,
      otpHash,
      expiresAt,
    },
  });

  await enqueueEmail({
    to: user.email,
    subject: `RegardsGarmentsERP Verification Code (${purpose})`,
    text: `Hello ${user.name}, your verification code is ${otp}. It expires in ${config.security.otpExpiresMinutes} minutes.`,
    html: `<p>Hello <strong>${user.name}</strong>,</p><p>Your verification code is: <strong style="font-size:20px;letter-spacing:4px;">${otp}</strong></p><p>This code expires in ${config.security.otpExpiresMinutes} minutes.</p>`,
  });
}

export const AuthService = {
  async login(
    identifier: string,
    password: string,
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    await ensureSuperAdmin();

    const user = await findUserByIdentifier(identifier);
    if (!user || !user.isActive) {
      await enqueueAuditLog({
        action: 'LOGIN_FAILED',
        entity: 'Auth',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { identifier, reason: 'user_not_found_or_inactive' },
      });
      throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid credentials');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(
        httpStatus.TOO_MANY_REQUESTS,
        'Account temporarily locked due to repeated failed login attempts. Try again later.'
      );
    }

    const isPasswordValid = await comparePassword(password, user.passwordHash);
    if (!isPasswordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
            : null,
        },
      });

      await enqueueAuditLog({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'Auth',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { attempts: nextAttempts, locked: shouldLock },
      });

      throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid credentials');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    if (user.twoFactorEnabled) {
      await createAndSendOtp(user, 'LOGIN_2FA');
      return {
        requiresOtp: true,
        identifier: user.email,
        message: 'OTP sent to your registered email address.',
      };
    }

    const session = await issueSessionForUser(user, meta);
    await enqueueAuditLog({
      userId: user.id,
      action: 'LOGIN',
      entity: 'Auth',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      requiresOtp: false,
      ...session,
    };
  },

  async requestOtp(identifier: string, purpose: string) {
    const user = await findUserByIdentifier(identifier);
    if (!user || !user.isActive) {
      // Do not leak user existence
      return { sent: true };
    }
    await createAndSendOtp(user, purpose);
    return { sent: true };
  },

  async verifyOtp(
    identifier: string,
    otp: string,
    purpose: string,
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    const user = await findUserByIdentifier(identifier);
    if (!user || !user.isActive) {
      throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid or expired OTP');
    }

    const record = await prisma.otpToken.findFirst({
      where: {
        userId: user.id,
        purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record || record.expiresAt < new Date()) {
      throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid or expired OTP');
    }

    if (record.attempts >= config.security.otpMaxAttempts) {
      await prisma.otpToken.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      });
      throw new AppError(
        httpStatus.TOO_MANY_REQUESTS,
        'Maximum OTP verification attempts exceeded. Request a new code.'
      );
    }

    const valid = verifyOtpHash(otp, record.otpHash, `${user.id}:${purpose}`);
    if (!valid) {
      await prisma.otpToken.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid OTP code');
    }

    await prisma.otpToken.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    });

    await enqueueAuditLog({
      userId: user.id,
      action: 'OTP_VERIFIED',
      entity: 'Auth',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { purpose },
    });

    if (purpose === 'LOGIN_2FA') {
      const session = await issueSessionForUser(user, meta);
      return { verified: true, ...session };
    }

    return { verified: true };
  },

  async resetPasswordWithOtp(identifier: string, otp: string, newPassword: string) {
    const user = await findUserByIdentifier(identifier);
    if (!user || !user.isActive) {
      throw new AppError(httpStatus.BAD_REQUEST, 'Invalid or expired OTP');
    }

    await this.verifyOtp(identifier, otp, 'PASSWORD_RESET', {});

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return { updated: true };
  },

  async refreshAccessToken(
    refreshToken: string,
    meta: { ipAddress?: string; userAgent?: string }
  ) {
    if (!refreshToken) {
      throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token is required');
    }

    const decoded = jwt.verify(refreshToken, config.jwt.refreshSecret, {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    }) as { userId: string };

    const tokenHash = hashToken(refreshToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.isActive) {
      throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token is invalid or revoked');
    }

    // Rotate refresh token atomically
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    return issueSessionForUser(stored.user, meta);
  },

  async logout(accessToken?: string, refreshToken?: string) {
    if (accessToken) {
      const decoded = jwt.decode(accessToken) as { exp?: number } | null;
      const ttl = decoded?.exp ? Math.max(1, decoded.exp - Math.floor(Date.now() / 1000)) : 900;
      await blacklistToken(hashToken(accessToken), ttl);
    }

    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return { loggedOut: true };
  },

  async getMe(userId: string) {
    return getOrSetCache(`erp:v1:user:me:${userId}`, 60, async () => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          username: true,
          email: true,
          name: true,
          role: true,
          roleName: true,
          factory: true,
          twoFactorEnabled: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
      if (!user) throw new AppError(httpStatus.NOT_FOUND, 'User not found');
      return user;
    });
  },

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError(httpStatus.NOT_FOUND, 'User not found');

    const ok = await comparePassword(currentPassword, user.passwordHash);
    if (!ok) throw new AppError(httpStatus.UNAUTHORIZED, 'Current password is incorrect');

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await invalidateCachePrefix(`erp:v1:user:me:${userId}`);
    return { changed: true };
  },

  async createUser(payload: {
    username: string;
    email: string;
    name: string;
    password: string;
    role: string;
    roleName?: string;
    factory?: string;
    twoFactorEnabled?: boolean;
  }) {
    const normalizedRole = payload.role.trim().toUpperCase();
    const dbRole = await prisma.role.findUnique({ where: { code: normalizedRole } });
    if (!dbRole && normalizedRole !== 'SUPERADMIN') {
      throw new AppError(httpStatus.BAD_REQUEST, `Role '${normalizedRole}' does not exist`);
    }

    const passwordHash = await hashPassword(payload.password);
    const created = await prisma.user.create({
      data: {
        username: payload.username.toUpperCase(),
        email: payload.email.toLowerCase(),
        name: payload.name,
        passwordHash,
        role: normalizedRole,
        roleName: payload.roleName ?? dbRole?.name ?? normalizedRole,
        factory: payload.factory ?? 'Regards Fashion Ltd.',
        twoFactorEnabled: payload.twoFactorEnabled ?? false,
      },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        roleName: true,
        factory: true,
        isActive: true,
        twoFactorEnabled: true,
        createdAt: true,
      },
    });
    return created;
  },

  async listUsers(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['username', 'email', 'name', 'factory'])
      .filter(['role', 'isActive', 'factory'])
      .sort(['createdAt', 'username', 'email', 'role'], 'createdAt')
      .paginate(100);

    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        select: {
          id: true,
          username: true,
          email: true,
          name: true,
          role: true,
          roleName: true,
          factory: true,
          isActive: true,
          twoFactorEnabled: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where: opts.where }),
    ]);

    return {
      meta: qb.buildMeta(total),
      data: rows,
    };
  },

  async updateUser(
    id: string,
    payload: {
      name?: string;
      role?: string;
      roleName?: string;
      factory?: string;
      isActive?: boolean;
      password?: string;
    }
  ) {
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'User not found');

    let nextRole = existing.role;
    let nextRoleName = payload.roleName ?? existing.roleName;
    if (payload.role) {
      nextRole = payload.role.trim().toUpperCase();
      const dbRole = await prisma.role.findUnique({ where: { code: nextRole } });
      if (!dbRole && nextRole !== 'SUPERADMIN') {
        throw new AppError(httpStatus.BAD_REQUEST, `Role '${nextRole}' does not exist`);
      }
      nextRoleName = payload.roleName ?? dbRole?.name ?? nextRole;
    }

    const passwordHash = payload.password ? await hashPassword(payload.password) : undefined;
    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.role !== undefined ? { role: nextRole, roleName: nextRoleName } : {}),
        ...(payload.factory !== undefined ? { factory: payload.factory } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
        ...(passwordHash ? { passwordHash } : {}),
      },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        roleName: true,
        factory: true,
        isActive: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    await invalidateCachePrefix(`erp:v1:user:me:${id}`);
    return updated;
  },

  async deleteUser(id: string, actorId: string) {
    if (id === actorId) {
      throw new AppError(httpStatus.BAD_REQUEST, 'Cannot delete your own active account');
    }
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'User not found');
    if (existing.role === 'SUPERADMIN') {
      throw new AppError(httpStatus.FORBIDDEN, 'Cannot delete a Super Admin account');
    }
    await prisma.user.delete({ where: { id } });
    await invalidateCachePrefix(`erp:v1:user:me:${id}`);
    return { id };
  },
};
