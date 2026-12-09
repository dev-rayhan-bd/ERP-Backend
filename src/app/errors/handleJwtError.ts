import httpStatus from 'http-status';
import { NormalizedError } from './types';

export function handleJwtError(err: Error): NormalizedError {
  const isExpired = err.name === 'TokenExpiredError';
  return {
    statusCode: httpStatus.UNAUTHORIZED,
    message: isExpired ? 'Session token has expired' : 'Invalid authentication token',
    errorSources: [
      {
        path: 'authorization',
        message: isExpired ? 'Please refresh your token or sign in again.' : 'Malformed or invalid JWT.',
      },
    ],
  };
}
