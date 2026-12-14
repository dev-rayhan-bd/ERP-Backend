import { Router } from 'express';
import { auth } from '@/app/middlewares/auth';
import { authRateLimiter } from '@/app/middlewares/rateLimiter';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { AuthController } from './auth.controller';
import {
  changePasswordSchema,
  createUserSchema,
  loginSchema,
  requestOtpSchema,
  resetPasswordWithOtpSchema,
  updateUserSchema,
  verifyOtpSchema,
} from './auth.validation';

const router = Router();

router.post('/login', authRateLimiter, validateRequest(loginSchema), AuthController.login);
router.post('/otp/request', authRateLimiter, validateRequest(requestOtpSchema), AuthController.requestOtp);
router.post('/otp/verify', authRateLimiter, validateRequest(verifyOtpSchema), AuthController.verifyOtp);
router.post(
  '/password/reset',
  authRateLimiter,
  validateRequest(resetPasswordWithOtpSchema),
  AuthController.resetPasswordWithOtp
);
router.post('/refresh-token', authRateLimiter, AuthController.refreshToken);
router.post('/logout', auth(), AuthController.logout);
router.get('/me', auth(), AuthController.me);
router.post(
  '/change-password',
  auth(),
  validateRequest(changePasswordSchema),
  AuthController.changePassword
);

router.get('/users', auth('SUPERADMIN'), AuthController.listUsers);
router.post(
  '/users',
  auth('SUPERADMIN'),
  validateRequest(createUserSchema),
  AuthController.createUser
);
router.patch(
  '/users/:id',
  auth('SUPERADMIN'),
  validateRequest(updateUserSchema),
  AuthController.updateUser
);
router.delete('/users/:id', auth('SUPERADMIN'), AuthController.deleteUser);

export const AuthRoutes = router;
