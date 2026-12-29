import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('GET /api/health', () => {
  it('returns status ok and database status', async () => {
    const app = createApp({ getDbStatus: () => 'connected' });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'connected' });
  });

  it('reports disconnected when database is not connected', async () => {
    const app = createApp({ getDbStatus: () => 'disconnected' });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'disconnected' });
  });
});
