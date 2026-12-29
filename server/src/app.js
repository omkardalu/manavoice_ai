import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDbStatus as defaultGetDbStatus } from './db.js';
import { createDepartmentsRouter } from './routes/departments.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createLandmarksRouter } from './routes/landmarks.js';
import { createSessionRouter } from './routes/session.js';
import { createTurnRouter } from './routes/turn.js';
import { createTicketsRouter } from './routes/tickets.js';
import { createVoiceRouter } from './routes/voice.js';
import { requireAdmin } from './services/auth.js';
import { createRateLimiter } from './services/rateLimit.js';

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
  adminKey = '',
  clientUrl = config.clientUrl,
  rateLimit = {},
  geocoder,
} = {}) {
  const app = express();
  const allowedOrigins = parseAllowedOrigins(clientUrl);

  app.use(
    cors({
      origin: allowedOrigins.length ? allowedOrigins : false,
    })
  );
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      database: getDbStatus(),
    });
  });

  const limiter = createRateLimiter(rateLimit);
  const adminOnly = requireAdmin(adminKey);

  app.use('/api/session', createSessionRouter());
  app.use(
    '/api/turn',
    limiter,
    createTurnRouter({ llmClient, onIncidentUpdated, geocoder })
  );
  app.use(
    '/api/incidents',
    adminOnly,
    createIncidentsRouter({ onIncidentUpdated })
  );
  app.use('/api/landmarks', adminOnly, createLandmarksRouter());
  app.use('/api/departments', adminOnly, createDepartmentsRouter());
  app.use('/api/tickets', adminOnly, createTicketsRouter({ onIncidentUpdated }));
  app.use(
    '/api/voice',
    limiter,
    createVoiceRouter({ llmClient, onIncidentUpdated, speechService, geocoder })
  );

  return app;
}
