import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDbStatus as defaultGetDbStatus } from './db.js';
import { createTurnRouter } from './routes/turn.js';
import { createTicketsRouter } from './routes/tickets.js';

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
  app.use('/api/tickets', createTicketsRouter());

  return app;
}
