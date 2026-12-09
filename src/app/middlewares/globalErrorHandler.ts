import { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import httpStatus from 'http-status';
import { config } from '@/app/config';
import { AppError } from '@/app/errors/AppError';
import { handleZodError } from '@/app/errors/handleZodError';
import { handlePrismaError } from '@/app/errors/handlePrismaError';
import { handleJwtError } from '@/app/errors/handleJwtError';
import { ErrorSource } from '@/app/errors/types';

export const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
  let message = 'Something went wrong';
  let errorSources: ErrorSource[] = [{ path: '', message: 'Unexpected internal error' }];

  if (err instanceof ZodError) {
    const normalized = handleZodError(err);
    statusCode = normalized.statusCode;
    message = normalized.message;
    errorSources = normalized.errorSources;
  } else if (
    err instanceof Prisma.PrismaClientKnownRequestError ||
    err instanceof Prisma.PrismaClientValidationError
  ) {
    const normalized = handlePrismaError(err);
    statusCode = normalized.statusCode;
    message = normalized.message;
    errorSources = normalized.errorSources;
  } else if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
    const normalized = handleJwtError(err);
    statusCode = normalized.statusCode;
    message = normalized.message;
    errorSources = normalized.errorSources;
  } else if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    errorSources = [{ path: '', message: err.message }];
  } else if (err instanceof Error) {
    message = config.isProd ? 'Internal server error' : err.message;
    errorSources = [{ path: '', message }];
  }

  if (!config.isTest) {
    console.error(`[error] ${statusCode} - ${message}`, config.isProd ? '' : err);
  }

  res.status(statusCode).json({
    success: false,
    statusCode,
    message,
    errorSources,
    ...(config.isProd ? {} : { stack: err instanceof Error ? err.stack : undefined }),
  });
};
