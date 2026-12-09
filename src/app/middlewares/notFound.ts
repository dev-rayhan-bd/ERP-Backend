import { RequestHandler } from 'express';
import httpStatus from 'http-status';

export const notFound: RequestHandler = (req, res) => {
  res.status(httpStatus.NOT_FOUND).json({
    success: false,
    statusCode: httpStatus.NOT_FOUND,
    message: `API route not found: ${req.method} ${req.originalUrl}`,
    errorSources: [{ path: req.originalUrl, message: 'Endpoint does not exist' }],
  });
};
