import { Request, Response } from 'express';
import httpStatus from 'http-status';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { config } from '@/app/config';
import { AuthService } from './auth.service';

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const cookieBase = {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax' as const,
    path: '/',
  };
  res.cookie('accessToken', accessToken, {
    ...cookieBase,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('refreshToken', refreshToken, {
    ...cookieBase,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function getClientMeta(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  };
}

export const AuthController = {
  login: catchAsync(async (req, res) => {
    const { identifier, password } = req.body;
    const result = await AuthService.login(identifier, password, getClientMeta(req));

    if (!result.requiresOtp && 'accessToken' in result && result.accessToken && result.refreshToken) {
      setAuthCookies(res, result.accessToken, result.refreshToken);
    }

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: result.requiresOtp ? 'OTP verification required' : 'Login successful',
      data: result,
    });
  }),

  requestOtp: catchAsync(async (req, res) => {
    const { identifier, purpose } = req.body;
    const result = await AuthService.requestOtp(identifier, purpose);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'If the account exists, an OTP has been sent.',
      data: result,
    });
  }),

  verifyOtp: catchAsync(async (req, res) => {
    const { identifier, otp, purpose } = req.body;
    const result = await AuthService.verifyOtp(identifier, otp, purpose, getClientMeta(req));

    if ('accessToken' in result && result.accessToken && result.refreshToken) {
      setAuthCookies(res, result.accessToken, result.refreshToken);
    }

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'OTP verified successfully',
      data: result,
    });
  }),

  resetPasswordWithOtp: catchAsync(async (req, res) => {
    const { identifier, otp, newPassword } = req.body;
    const result = await AuthService.resetPasswordWithOtp(identifier, otp, newPassword);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Password reset successfully',
      data: result,
    });
  }),

  refreshToken: catchAsync(async (req, res) => {
    const token = (req.cookies?.refreshToken as string | undefined) || req.body?.refreshToken;
    const result = await AuthService.refreshAccessToken(token, getClientMeta(req));
    setAuthCookies(res, result.accessToken, result.refreshToken);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Token refreshed successfully',
      data: result,
    });
  }),

  logout: catchAsync(async (req, res) => {
    const refreshToken = (req.cookies?.refreshToken as string | undefined) || req.body?.refreshToken;
    await AuthService.logout(req.accessToken, refreshToken);
    res.clearCookie('accessToken', { path: '/' });
    res.clearCookie('refreshToken', { path: '/' });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Logged out successfully',
      data: { loggedOut: true },
    });
  }),

  me: catchAsync(async (req, res) => {
    const result = await AuthService.getMe(req.user!.userId);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'User profile fetched',
      data: result,
    });
  }),

  changePassword: catchAsync(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const result = await AuthService.changePassword(
      req.user!.userId,
      currentPassword,
      newPassword
    );
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Password updated successfully',
      data: result,
    });
  }),

  createUser: catchAsync(async (req, res) => {
    const result = await AuthService.createUser(req.body);
    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      message: 'User created successfully',
      data: result,
    });
  }),

  listUsers: catchAsync(async (req, res) => {
    const result = await AuthService.listUsers(req.query);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Users retrieved successfully',
      meta: result.meta,
      data: result.data,
    });
  }),

  updateUser: catchAsync(async (req, res) => {
    const result = await AuthService.updateUser(String(req.params.id), req.body);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'User updated successfully',
      data: result,
    });
  }),

  deleteUser: catchAsync(async (req, res) => {
    const result = await AuthService.deleteUser(String(req.params.id), req.user!.userId);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'User deleted successfully',
      data: result,
    });
  }),
};
