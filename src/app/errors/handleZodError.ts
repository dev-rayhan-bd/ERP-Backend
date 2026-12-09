import { ZodError } from 'zod';
import httpStatus from 'http-status';
import { NormalizedError, ErrorSource } from './types';

export function handleZodError(err: ZodError): NormalizedError {
  const errorSources: ErrorSource[] = err.issues.map((issue) => ({
    path: issue.path[issue.path.length - 1] ?? 'body',
    message: issue.message,
  }));

  return {
    statusCode: httpStatus.BAD_REQUEST,
    message: 'Validation failed',
    errorSources,
  };
}
