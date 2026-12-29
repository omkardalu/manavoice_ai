import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Ticket } from '../src/models/Ticket.js';
import { createTicketsForIncident } from '../src/services/dispatch.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([Incident.deleteMany({}), Ticket.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('access control, CORS and rate limiting', () => {
  it('requires a matching admin key on dashboard endpoints when an admin key is configured', async () => {
    const app = createApp({ adminKey: 'super-secret-key' });
    const incident = await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['c1'],
    });
    const [ticket] = await createTicketsForIncident(incident);

    const listNoKey = await request(app).get('/api/incidents');
    expect(listNoKey.status).toBe(401);

    const listWrongKey = await request(app)
      .get('/api/incidents')
      .set('x-admin-key', 'wrong-key');
    expect(listWrongKey.status).toBe(401);

    const listOk = await request(app)
      .get('/api/incidents')
      .set('x-admin-key', 'super-secret-key');
    expect(listOk.status).toBe(200);
    expect(listOk.body.incidents).toHaveLength(1);

    const doneNoKey = await request(app).post(`/api/tickets/${ticket._id}/done`);
    expect(doneNoKey.status).toBe(401);

    const verifyNoKey = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: 'yes' });
    expect(verifyNoKey.status).toBe(401);

    const doneOk = await request(app)
      .post(`/api/tickets/${ticket._id}/done`)
      .set('x-admin-key', 'super-secret-key');
    expect(doneOk.status).toBe(200);
  });

  it('does not allow cross-origin requests when no CLIENT_URL is configured', async () => {
    const app = createApp({ clientUrl: '' });
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();

    const allowed = createApp({ clientUrl: 'https://good.example' });
    const ok = await request(allowed)
      .get('/api/health')
      .set('Origin', 'https://good.example');
    expect(ok.headers['access-control-allow-origin']).toBe('https://good.example');
  });

  it('rate limits repeated turn requests', async () => {
    const app = createApp({ rateLimit: { windowMs: 60000, max: 2 } });

    const first = await request(app).post('/api/turn').send({ callerId: 'c1' });
    const second = await request(app).post('/api/turn').send({ callerId: 'c1' });
    const third = await request(app).post('/api/turn').send({ callerId: 'c1' });

    expect(first.status).toBe(400);
    expect(second.status).toBe(400);
    expect(third.status).toBe(429);
    expect(third.body.error).toMatch(/too many/i);
  });

  it('rejects oversized text and callerId', async () => {
    const app = createApp({ llmClient: { generateContent: vi.fn() } });

    const longText = await request(app)
      .post('/api/turn')
      .send({ callerId: 'c1', text: 'a'.repeat(501) });
    expect(longText.status).toBe(400);
    expect(longText.body.error).toMatch(/500/);

    const longCaller = await request(app)
      .post('/api/turn')
      .send({ callerId: 'c'.repeat(101), text: 'hi' });
    expect(longCaller.status).toBe(400);
    expect(longCaller.body.error).toMatch(/100/);
  });
});
