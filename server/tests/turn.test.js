import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Session } from '../src/models/Session.js';
import { SAFETY_WARNING_TE } from '../src/services/safety.js';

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

  it('intercepts the first hazard before the LLM and works even if the LLM is down', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockRejectedValue(new Error('LLM unavailable'));

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-1',
      text: 'wire spark avutundi',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      reply: SAFETY_WARNING_TE,
      incidentId: null,
      safety: true,
    });
    expect(mockGenerateContent).not.toHaveBeenCalled();

    const session = await Session.findOne({ callerId: 'caller-hazard-1' });
    expect(session.safetyWarned).toBe(true);
    expect(session.messages).toHaveLength(2);
  });

  it('marks later incident critical after a safety warning and skips repeating warning', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: { type: 'live_wire_water', landmarkText: 'Duvvada' },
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
                    args: { type: 'live_wire_water', landmarkText: 'Duvvada' },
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
              parts: [{ text: 'Duvvada report register chesamu.' }],
            },
          },
        ],
      });

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-2',
      text: 'wire spark avutundi',
    });
    expect(first.body.safety).toBe(true);
    expect(first.body.reply).toBe(SAFETY_WARNING_TE);

    const second = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-2',
      text: 'Duvvada lo wire spark avutundi, evariki gayam kaledu',
    });
    expect(second.status).toBe(200);
    expect(second.body.safety).toBe(false);
    expect(second.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(second.body.incidentId);
    expect(incident.priority).toBe('critical');
  });

  it('upgrades an existing session incident to critical on first hazard', async () => {
    const existing = await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka',
      reporters: ['caller-hazard-3'],
      priority: 'normal',
    });
    await Session.create({
      callerId: 'caller-hazard-3',
      incidentId: existing._id,
      messages: [],
    });

    const mockGenerateContent = vi
      .fn()
      .mockRejectedValue(new Error('LLM down'));

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-3',
      text: 'pole fell into water',
    });

    expect(res.status).toBe(200);
    expect(res.body.safety).toBe(true);
    expect(res.body.reply).toBe(SAFETY_WARNING_TE);
    expect(res.body.incidentId).toBe(existing._id.toString());

    const updated = await Incident.findById(existing._id);
    expect(updated.priority).toBe('critical');
  });
});
