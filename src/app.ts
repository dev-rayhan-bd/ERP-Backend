import express from 'express';
import cookieParser from 'cookie-parser';
import { applySecurityMiddlewares } from '@/app/middlewares/security';
import { globalRateLimiter } from '@/app/middlewares/rateLimiter';
import { globalErrorHandler } from '@/app/middlewares/globalErrorHandler';
import { notFound } from '@/app/middlewares/notFound';
import routes from '@/app/routes';

const app = express();

applySecurityMiddlewares(app);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use('/api', globalRateLimiter);

app.use('/api/v1', routes);

app.use(notFound);
app.use(globalErrorHandler);

export default app;
