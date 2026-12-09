import { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPage: number;
}

export interface ApiResponsePayload<T> {
  statusCode: number;
  success?: boolean;
  message?: string;
  meta?: PaginationMeta;
  data: T;
}

export function sendResponse<T>(res: Response, payload: ApiResponsePayload<T>): void {
  const { statusCode, success = true, message = 'Request successful', meta, data } = payload;
  res.status(statusCode).json({
    success,
    statusCode,
    message,
    ...(meta ? { meta } : {}),
    data,
  });
}
