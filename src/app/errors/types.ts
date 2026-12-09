export interface ErrorSource {
  path: string | number;
  message: string;
}

export interface NormalizedError {
  statusCode: number;
  message: string;
  errorSources: ErrorSource[];
}
