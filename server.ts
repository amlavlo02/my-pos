import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { db, initSchema } from './server/db.ts';
import { seedDatabase } from './server/seed.ts';
import { authAndUsersRouter } from './server/routes/authAndUsers.ts';
import { catalogAndInventoryRouter } from './server/routes/catalogAndInventory.ts';
import { salesAndPurchasesRouter } from './server/routes/salesAndPurchases.ts';
import { operationsAndReportsRouter } from './server/routes/operationsAndReports.ts';

initSchema();
seedDatabase();

const app = express();
const PORT = 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Serve uploaded product/staff/logo images safely
app.use('/uploads', express.static(path.resolve(process.cwd(), 'public', 'uploads')));

// API Routes
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Alpha POS Business Suite' });
});

app.use('/api', authAndUsersRouter);
app.use('/api', catalogAndInventoryRouter);
app.use('/api', salesAndPurchasesRouter);
app.use('/api', operationsAndReportsRouter);

// API error logging & clean JSON responses
app.use('/api', (err: Error, req: Request, res: Response, _next: NextFunction) => {
  console.error('API Error:', err.message);
  try {
    db.prepare(`INSERT INTO error_logs (route, method, message, stack) VALUES (?, ?, ?, ?)`).run(
      req.originalUrl,
      req.method,
      err.message.slice(0, 500),
      (err.stack || '').slice(0, 1000),
    );
  } catch {
    // Ignore logging errors
  }
  res.status(500).json({ error: 'An internal server error occurred.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Alpha POS server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
