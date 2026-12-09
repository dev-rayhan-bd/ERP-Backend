import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import httpStatus from 'http-status';
import { config } from '@/app/config';
import { AppError } from '@/app/errors/AppError';
import { prisma } from '@/app/lib/prisma';
import { hashToken } from '@/app/utils/crypto';
import { isTokenBlacklisted } from '@/app/lib/redis';

export type AppRole =
  | 'SUPERADMIN'
  | 'MERCHANDISER'
  | 'PLANNER'
  | 'PRODUCTION'
  | 'HR_ADMIN';

export interface AuthenticatedUser {
  userId: string;
  username: string;
  email: string;
  role: AppRole;
  factory: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      accessToken?: string;
    }
  }
}

export function auth(...requiredRoles: AppRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : undefined;
      const cookieToken = req.cookies?.accessToken as string | undefined;
      const token = bearerToken || cookieToken;

      if (!token) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Authentication required');
      }

      const tokenHash = hashToken(token);
      if (await isTokenBlacklisted(tokenHash)) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Token has been revoked');
      }

      const decoded = jwt.verify(token, config.jwt.accessSecret, {
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      }) as JwtPayload & AuthenticatedUser;

      const dbUser = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: { id: true, username: true, email: true, role: true, factory: true, isActive: true },
      });

      if (!dbUser || !dbUser.isActive) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Account is disabled or no longer exists');
      }

      const userRole = dbUser.role as AppRole;
      if (requiredRoles.length > 0 && userRole !== 'SUPERADMIN' && !requiredRoles.includes(userRole)) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          'You do not have permission to perform this action'
        );
      }

      req.user = {
        userId: dbUser.id,
        username: dbUser.username,
        email: dbUser.email,
        role: userRole,
        factory: dbUser.factory,
      };
      req.accessToken = token;

      next();
    } catch (err) {
      next(err);
    }
  };
}
