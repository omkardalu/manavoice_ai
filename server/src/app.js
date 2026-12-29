import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDbStatus as defaultGetDbStatus } from './db.js';
import { createTurnRouter } from './routes/turn.js';

export function createApp({ getDbStatus = defaultGetDbStatus, llmClient } = {}) {
  const app = express();

  app.use(
    cors({
      origin: config.clientUrl,
    })
  );
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      database: getDbStatus(),
    });
  });

  app.use('/api/turn', createTurnRouter({ llmClient }));

  return app;
}
