import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDbStatus as defaultGetDbStatus } from './db.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createTurnRouter } from './routes/turn.js';
import { createTicketsRouter } from './routes/tickets.js';

export function createApp({
  getDbStatus = defaultGetDbStatus,
  llmClient,
  onIncidentUpdated,
} = {}) {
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

  app.use('/api/turn', createTurnRouter({ llmClient, onIncidentUpdated }));
  app.use('/api/incidents', createIncidentsRouter());
  app.use('/api/tickets', createTicketsRouter({ onIncidentUpdated }));

  return app;
}
