import { Prisma } from '@prisma/client';
import httpStatus from 'http-status';
import { NormalizedError, ErrorSource } from './types';

export function handlePrismaError(
  err: Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientValidationError
): NormalizedError {
  if (err instanceof Prisma.PrismaClientValidationError) {
    return {
      statusCode: httpStatus.BAD_REQUEST,
      message: 'Invalid database query payload',
      errorSources: [{ path: '', message: 'Invalid field or data type provided.' }],
    };
  }

  const errorSources: ErrorSource[] = [];

  switch (err.code) {
    case 'P2002': {
      const target = Array.isArray(err.meta?.target)
        ? err.meta.target.join(', ')
        : String(err.meta?.target ?? 'field');
      errorSources.push({
        path: target,
        message: `Duplicate value for unique field: ${target}`,
      });
      return {
        statusCode: httpStatus.CONFLICT,
        message: 'Duplicate record already exists',
        errorSources,
      };
    }
    case 'P2025': {
      errorSources.push({
        path: '',
        message: String(err.meta?.cause ?? 'Requested record not found'),
      });
      return {
        statusCode: httpStatus.NOT_FOUND,
        message: 'Record not found',
        errorSources,
      };
    }
    case 'P2003': {
      const field = String(err.meta?.field_name ?? 'relation');
      errorSources.push({
        path: field,
        message: `Invalid foreign key reference on ${field}`,
      });
      return {
        statusCode: httpStatus.BAD_REQUEST,
        message: 'Foreign key constraint failed',
        errorSources,
      };
    }
    default: {
      errorSources.push({
        path: '',
        message: 'Database operation failed',
      });
      return {
        statusCode: httpStatus.INTERNAL_SERVER_ERROR,
        message: 'Database error',
        errorSources,
      };
    }
  }
}
