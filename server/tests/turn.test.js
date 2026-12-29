import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Session } from '../src/models/Session.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([Incident.deleteMany({}), Session.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('POST /api/turn', () => {
  it('returns 400 when callerId or text is missing', async () => {
    const app = createApp({ llmClient: { generateContent: vi.fn() } });
    const res = await request(app).post('/api/turn').send({ callerId: 'c1' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('creates a power_outage incident for "Gajuwaka lo current ledu" with mocked LLM', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: { type: 'power_outage', landmarkText: 'Gajuwaka' },
          },
        ],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    name: 'createIncident',
                    args: { type: 'power_outage', landmarkText: 'Gajuwaka' },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Gajuwaka lo power outage report register chesamu.' }],
            },
          },
        ],
      });

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-1',
      text: 'Gajuwaka lo current ledu',
    });

    expect(res.status).toBe(200);
    expect(res.body.safety).toBe(false);
    expect(res.body.incidentId).toBeTruthy();
    expect(res.body.reply).toBe('Gajuwaka lo power outage report register chesamu.');

    const incident = await Incident.findById(res.body.incidentId);
    expect(incident).not.toBeNull();
    expect(incident.type).toBe('power_outage');
    expect(incident.landmarkText).toBe('Gajuwaka');
    expect(incident.reporters).toContain('caller-1');

    const session = await Session.findOne({ callerId: 'caller-1' });
    expect(session).not.toBeNull();
    expect(session.messages).toHaveLength(2);
    expect(session.incidentId.toString()).toBe(res.body.incidentId);
  });

  it('persists conversation messages across turns for the same callerId', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Meeru ae area lo unnaru?' }],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: { type: 'water_leak', landmarkText: 'MVP Colony' },
          },
        ],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    name: 'createIncident',
                    args: { type: 'water_leak', landmarkText: 'MVP Colony' },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'MVP Colony water leak report register chesamu.' }],
            },
          },
        ],
      });

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'caller-2',
      text: 'Neellu leak avutunnayi',
    });
    expect(first.status).toBe(200);
    expect(first.body.incidentId).toBeNull();

    const second = await request(app).post('/api/turn').send({
      callerId: 'caller-2',
      text: 'MVP Colony',
    });
    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeTruthy();

    const session = await Session.findOne({ callerId: 'caller-2' });
    expect(session.messages).toHaveLength(4);
  });
});
