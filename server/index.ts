import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { csrfProtection } from './auth.js';
import { getStoredFile, initializeDatabase, pool } from './db.js';
import { env } from './env.js';
import { startBackgroundJobs, stopBackgroundJobs } from './scheduler.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { depositsRouter } from './routes/deposits.js';
import { adminSupportRouter, supportRouter } from './routes/support.js';
import { walletRouter } from './routes/wallet.js';
import { withdrawalsRouter } from './routes/withdrawals.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  }),
);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const globalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

app.use('/api', globalApiLimiter);
app.use('/api', csrfProtection);

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'mecorpay', db: 'postgres', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ ok: false, service: 'mecorpay', db: 'unreachable' });
  }
});

// Public gift card logo serving from PostgreSQL persistent storage
app.get('/api/public/logos/:filename', async (req, res) => {
  const safeName = path.basename(req.params.filename);
  const file = await getStoredFile(`logo:${safeName}`);
  if (!file) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(file.data);
});

app.use('/api/auth', authRouter);
app.use('/api/wallet', walletRouter);
app.use('/api/deposits', depositsRouter);
app.use('/api/withdrawals', withdrawalsRouter);
app.use('/api/support', supportRouter);
app.use('/api/admin/support', adminSupportRouter);
app.use('/api/admin', adminRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Serve built frontend in production (when dist/ exists)
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server error]', err instanceof Error ? err.message : err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  }
});

async function bootstrap() {
  await initializeDatabase();
  startBackgroundJobs();

  const listenHost = process.env.HOST || (env.isProd ? '0.0.0.0' : '127.0.0.1');
  const server = app.listen(env.port, listenHost, () => {
    console.log(`MecorPay API listening on http://${listenHost}:${env.port} (${env.nodeEnv}, PostgreSQL)`);
  });

  const shutdown = () => {
    stopBackgroundJobs();
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[fatal startup error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
