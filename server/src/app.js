import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDbStatus as defaultGetDbStatus } from './db.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createTurnRouter } from './routes/turn.js';
import { createTicketsRouter } from './routes/tickets.js';
import { createVoiceRouter } from './routes/voice.js';

export function parseAllowedOrigins(clientUrl = '') {
  return clientUrl
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function createApp({
  getDbStatus = defaultGetDbStatus,
  llmClient,
  onIncidentUpdated,
  speechService,
} = {}) {
  const app = express();
  const allowedOrigins = parseAllowedOrigins(config.clientUrl);

  app.use(
    cors({
      origin: allowedOrigins.length <= 1 ? allowedOrigins[0] || '*' : allowedOrigins,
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
  app.use('/api/incidents', createIncidentsRouter({ onIncidentUpdated }));
  app.use('/api/tickets', createTicketsRouter({ onIncidentUpdated }));
  app.use(
    '/api/voice',
    createVoiceRouter({ llmClient, onIncidentUpdated, speechService })
  );

  return app;
}
