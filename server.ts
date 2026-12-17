import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './server/routes.ts';
import { getDb } from './server/store.ts';

dotenv.config();

async function startServer() {
  // Initialize relational store and generate sample academic PDFs on startup
  getDb();

  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  // Block direct HTTP access to private server directories & secrets (defense-in-depth for Vite dev & prod)
  app.use((req, res, next) => {
    let decodedPath = req.path;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      res.status(400).json({ error: 'Malformed request path.' });
      return;
    }
    const lower = decodedPath.toLowerCase();
    if (
      lower === '/uploads' ||
      lower.startsWith('/uploads/') ||
      lower === '/backups' ||
      lower.startsWith('/backups/') ||
      lower === '/data' ||
      lower.startsWith('/data/') ||
      lower === '/server' ||
      lower.startsWith('/server/') ||
      lower.startsWith('/.env') ||
      (lower.startsWith('/@fs/') && /\/(uploads|backups|data|server|\.env)(\/|$)/.test(lower))
    ) {
      res.status(403).json({ error: 'Direct access to private server storage is prohibited.' });
      return;
    }
    next();
  });

  // Mount REST API routes (uploads/ and backups/ are strictly NEVER exposed via static middleware)
  app.use('/api', createApiRouter());

  // Structured JSON error handler for oversized payloads or malformed JSON
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
      const message =
        status === 413
          ? 'Uploaded file exceeds the maximum allowed payload size.'
          : 'An unexpected server error occurred.';
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProduction && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Campus Resource Hub listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Campus Resource Hub server:', err);
  process.exit(1);
});
