import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Landmark } from '../src/models/Landmark.js';
import { Session } from '../src/models/Session.js';
import { Ticket } from '../src/models/Ticket.js';
import { seedLandmarks } from '../src/seed.js';
import { createTicketsForIncident } from '../src/services/dispatch.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await seedLandmarks();
});

afterEach(async () => {
  await Promise.all([
    Incident.deleteMany({}),
    Ticket.deleteMany({}),
    Session.deleteMany({}),
    Landmark.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('GET /api/incidents and incident:updated emitter', () => {
  it('returns incidents sorted critical first with tickets ordered by step', async () => {
    const app = createApp();

    const normal = await Incident.create({
      type: 'blocked_drain',
      landmarkText: 'Gajuwaka Junction',
      feederId: 'MOCK-FDR-GJ03',
      reporters: ['c1'],
      priority: 'normal',
      households: 1,
    });
    await createTicketsForIncident(normal);

    const high = await Incident.create({
      type: 'power_outage',
      landmarkText: 'MVP Colony Sector 4',
      feederId: 'MOCK-FDR-MV08',
      reporters: ['c1', 'c2', 'c3'],
      priority: 'high',
      households: 3,
    });
    await createTicketsForIncident(high);

    const critical = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Duvvada Railway Gate',
      feederId: 'MOCK-FDR-DV01',
      reporters: ['c9'],
      priority: 'critical',
      households: 1,
    });
    await createTicketsForIncident(critical);

    const res = await request(app).get('/api/incidents');
    expect(res.status).toBe(200);
    expect(res.body.incidents).toHaveLength(3);
    expect(res.body.incidents.map((i) => i.priority)).toEqual([
      'critical',
      'high',
      'normal',
    ]);
    expect(res.body.incidents[0].tickets.map((t) => t.step)).toEqual([1, 2, 3, 4]);
    expect(res.body.incidents[0].tickets[0].status).toBe('ready');
    expect(res.body.incidents[0].tickets[2].status).toBe('locked');
  });

  it('emits incident:updated on incident creation and ticket completion', async () => {
    const onIncidentUpdated = vi.fn();
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: { type: 'live_wire_water', landmarkText: 'Duvvada' },
          },
        ],
        candidates: [],
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Duvvada Railway Gate — Akkada janam unnara?' }],
            },
          },
        ],
      });

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      onIncidentUpdated,
    });

    const confirm = await request(app).post('/api/turn').send({
      callerId: 'emit-c1',
      text: 'Duvvada railway gate pakkana live wire water lo padindi',
    });

    expect(confirm.status).toBe(200);
    expect(confirm.body.incidentId).toBeTruthy();
    expect(onIncidentUpdated).toHaveBeenCalledTimes(1);
    expect(onIncidentUpdated.mock.calls[0][0].incidentId).toBe(
      confirm.body.incidentId
    );

    const [ticket] = await Ticket.find({ incidentId: confirm.body.incidentId });
    const doneRes = await request(app).post(`/api/tickets/${ticket._id}/done`);
    expect(doneRes.status).toBe(200);
    expect(onIncidentUpdated).toHaveBeenCalledTimes(2);
  });
});
