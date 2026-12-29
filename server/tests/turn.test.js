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
import { SAFETY_WARNING_TE } from '../src/services/safety.js';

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
    Session.deleteMany({}),
    Ticket.deleteMany({}),
    Landmark.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

function mockCreateIncidentCall(type, landmarkText, facts = []) {
  const args = { type, landmarkText, ...(facts.length ? { facts } : {}) };
  return {
    functionCalls: [{ name: 'createIncident', args }],
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ functionCall: { name: 'createIncident', args } }],
        },
      },
    ],
  };
}

function textReply(text) {
  return {
    functionCalls: [],
    candidates: [{ content: { role: 'model', parts: [{ text }] } }],
  };
}

function createLlm(...responses) {
  const generateContent = vi.fn();
  for (const response of responses) {
    if (response instanceof Error) {
      generateContent.mockRejectedValueOnce(response);
    } else {
      generateContent.mockResolvedValueOnce(response);
    }
  }
  return { generateContent };
}

const noGeocode = async () => null;

async function answerTriage(app, callerId, answers) {
  for (const answer of answers) {
    await request(app).post('/api/turn').send({ callerId, text: answer });
  }
  return request(app).post('/api/turn').send({ callerId, text: 'avunu' });
}

const POWER_REPLIES = [
  textReply('Gajuwaka Junction — Oke intika leda motham veedhika?'),
  textReply('Eppati nundi current ledu?'),
  textReply('Spark leda kaalina vaasana unda?'),
  textReply('Problem: power outage. Idi correct ena? (Avunu / Ledu)'),
];

describe('POST /api/turn', () => {
  it('returns 400 when callerId or text is missing', async () => {
    const app = createApp({ llmClient: { generateContent: vi.fn() } });
    const res = await request(app).post('/api/turn').send({ callerId: 'c1' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('asks the first triage question and creates nothing until triage finishes and the caller confirms', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce(
        mockCreateIncidentCall('power_outage', 'Duvvada railway gate pakkana')
      )
      .mockResolvedValueOnce(
        textReply('Duvvada Railway Gate — Oke intika leda motham veedhika?')
      )
      .mockResolvedValueOnce(textReply('Eppati nundi current ledu?'))
      .mockResolvedValueOnce(textReply('Spark leda kaalina vaasana unda?'))
      .mockResolvedValueOnce(
        textReply('Problem: power outage at Duvvada Railway Gate. Idi correct ena?')
      );

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'caller-1',
      text: 'Duvvada railway gate pakkana current ledu',
    });

    expect(first.status).toBe(200);
    expect(first.body.safety).toBe(false);
    expect(first.body.incidentId).toBeNull();
    expect(first.body.reply).toContain('Duvvada Railway Gate');
    expect(await Incident.countDocuments()).toBe(0);

    let session = await Session.findOne({ callerId: 'caller-1' });
    expect(session.draft.awaiting).toBe('triage');
    expect(session.triage.type).toBe('power_outage');
    expect(session.messages).toHaveLength(2);

    const second = await answerTriage(app, 'caller-1', [
      'motham street',
      '1 hour',
      'ledu',
    ]);

    expect(second.status).toBe(200);
    expect(second.body.safety).toBe(false);
    expect(second.body.incidentId).toBeTruthy();
    expect(second.body.reply).toMatch(/mock ETA/i);

    const incident = await Incident.findById(second.body.incidentId);
    expect(incident).not.toBeNull();
    expect(incident.type).toBe('power_outage');
    expect(incident.landmarkText).toBe('Duvvada Railway Gate');
    expect(incident.landmarkId).toBeTruthy();
    expect(incident.feederId).toBe('MOCK-FDR-DV01');
    expect(incident.ward).toBe('MOCK-WARD-65');
    expect(incident.waterZone).toBe('MOCK-WZ-WEST-01');
    expect(incident.reporters).toContain('caller-1');
    expect(incident.triageAnswers).toHaveLength(3);

    session = await Session.findOne({ callerId: 'caller-1' });
    expect(session.messages).toHaveLength(10);
    expect(session.incidentId.toString()).toBe(second.body.incidentId);
    expect(session.draft.landmarkId).toBeNull();
    expect(session.triage.stage).toBeNull();
  });

  it('asks a clarifying question for an unknown place and creates no incident', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce(
        mockCreateIncidentCall('water_leak', 'Atlantis Underwater Mall')
      );

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-unknown',
      text: 'Atlantis Underwater Mall lo water leak',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply).toMatch(/landmark|area/i);
    expect(await Incident.countDocuments()).toBe(0);
  });

  it('lists matching landmarks when location is ambiguous instead of guessing', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce(mockCreateIncidentCall('power_outage', 'junction'));

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-ambig',
      text: 'junction lo current ledu',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply).toMatch(/Gajuwaka Junction|Jagadamba Junction|Kurmannapalem Junction/);
    expect(await Incident.countDocuments()).toBe(0);
  });

  it('clears the pending triage when the caller denies the final confirmation', async () => {
    const app = createApp({
      llmClient: createLlm(
        mockCreateIncidentCall('power_outage', 'Gajuwaka'),
        ...POWER_REPLIES
      ),
      geocoder: noGeocode,
    });

    await request(app).post('/api/turn').send({
      callerId: 'caller-deny',
      text: 'Gajuwaka lo current ledu',
    });
    await request(app).post('/api/turn').send({ callerId: 'caller-deny', text: 'motham street' });
    await request(app).post('/api/turn').send({ callerId: 'caller-deny', text: '1 hour' });
    await request(app).post('/api/turn').send({ callerId: 'caller-deny', text: 'ledu' });

    const deny = await request(app).post('/api/turn').send({
      callerId: 'caller-deny',
      text: 'ledu',
    });

    expect(deny.status).toBe(200);
    expect(deny.body.incidentId).toBeNull();
    expect(await Incident.countDocuments()).toBe(0);

    const session = await Session.findOne({ callerId: 'caller-deny' });
    expect(session.draft.type).toBeNull();
    expect(session.draft.landmarkId).toBeNull();
    expect(session.triage.stage).toBeNull();
  });

  it('persists conversation messages across turns for the same callerId', async () => {
    const app = createApp({
      llmClient: createLlm(
        textReply('Meeru ae area lo unnaru?'),
        mockCreateIncidentCall('water_leak', 'MVP Colony'),
        textReply('MVP Colony Sector 4 — Leak entha ekkuvaga undi?')
      ),
      geocoder: noGeocode,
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
    expect(second.body.incidentId).toBeNull();
    expect(second.body.reply).toContain('MVP Colony Sector 4');

    const session = await Session.findOne({ callerId: 'caller-2' });
    expect(session.messages).toHaveLength(4);
    expect(session.draft.awaiting).toBe('triage');
  });

  it('intercepts the first hazard before the LLM and works even if the LLM is down', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockRejectedValue(new Error('LLM unavailable'));

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-1',
      text: 'wire spark avutundi',
    });

    expect(res.status).toBe(200);
    expect(res.body.safety).toBe(true);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply.startsWith(SAFETY_WARNING_TE)).toBe(true);
    expect(res.body.reply).toMatch(/landmark/i);
    expect(mockGenerateContent).not.toHaveBeenCalled();

    const session = await Session.findOne({ callerId: 'caller-hazard-1' });
    expect(session.safetyWarned).toBe(true);
    expect(session.messages).toHaveLength(2);
  });

  it('creates a critical incident immediately when a hazard report includes the location', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce(
        mockCreateIncidentCall('live_wire_water', 'Duvvada gate')
      )
      .mockResolvedValueOnce(textReply('Duvvada Railway Gate — Evarikaina gayam ayyinda?'));

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-2',
      text: 'wire spark avutundi',
    });
    expect(first.body.safety).toBe(true);
    expect(first.body.reply.startsWith(SAFETY_WARNING_TE)).toBe(true);

    const second = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-2',
      text: 'Duvvada gate lo wire spark avutundi, evariki gayam kaledu',
    });
    expect(second.status).toBe(200);
    expect(second.body.safety).toBe(false);
    expect(second.body.incidentId).toBeTruthy();
    expect(second.body.reply).toContain('Duvvada Railway Gate');

    const incident = await Incident.findById(second.body.incidentId);
    expect(incident.type).toBe('live_wire_water');
    expect(incident.priority).toBe('critical');
    expect(incident.feederId).toBe('MOCK-FDR-DV01');
    expect(await Ticket.countDocuments({ incidentId: incident._id })).toBe(4);
  });

  it('upgrades an existing session incident to critical on first hazard', async () => {
    const existing = await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['caller-hazard-3'],
      priority: 'normal',
    });
    await Session.create({
      callerId: 'caller-hazard-3',
      incidentId: existing._id,
      messages: [],
    });

    const app = createApp({
      llmClient: {
        generateContent: vi.fn().mockRejectedValue(new Error('LLM down')),
      },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'caller-hazard-3',
      text: 'pole fell into water',
    });

    expect(res.status).toBe(200);
    expect(res.body.safety).toBe(true);
    expect(res.body.reply.startsWith(SAFETY_WARNING_TE)).toBe(true);
    expect(res.body.incidentId).toBe(existing._id.toString());

    const updated = await Incident.findById(existing._id);
    expect(updated.priority).toBe('critical');
  });

  it('merges a second caller into the active incident and still warns on hazard', async () => {
    const app = createApp({
      llmClient: createLlm(
        mockCreateIncidentCall('power_outage', 'Gajuwaka junction'),
        ...POWER_REPLIES,
        mockCreateIncidentCall('power_outage', 'Gajuwaka'),
        ...POWER_REPLIES
      ),
      geocoder: noGeocode,
    });

    // Caller 1 completes triage and creates the incident
    await request(app).post('/api/turn').send({
      callerId: 'merge-c1',
      text: 'Gajuwaka junction lo current ledu',
    });
    const c1Confirm = await answerTriage(app, 'merge-c1', [
      'motham street',
      '1 hour',
      'ledu',
    ]);
    expect(c1Confirm.body.reply).toMatch(/mock ETA/i);
    expect(c1Confirm.body.reply).toContain('90');

    // Caller 2 completes triage and merges into the same incident
    await request(app).post('/api/turn').send({
      callerId: 'merge-c2',
      text: 'Gajuwaka lo current ledu',
    });
    const c2Confirm = await answerTriage(app, 'merge-c2', [
      'motham street',
      '1 hour',
      'ledu',
    ]);
    expect(c2Confirm.body.incidentId).toBe(c1Confirm.body.incidentId);

    const merged = await Incident.findById(c1Confirm.body.incidentId);
    expect(merged.households).toBe(2);
    expect(merged.reporters).toEqual(['merge-c1', 'merge-c2']);

    // Merged caller sending a hazard still gets the warning and raises priority
    const hazard = await request(app).post('/api/turn').send({
      callerId: 'merge-c2',
      text: 'wire spark avutundi',
    });
    expect(hazard.body.safety).toBe(true);
    expect(hazard.body.reply.startsWith(SAFETY_WARNING_TE)).toBe(true);

    const upgraded = await Incident.findById(c1Confirm.body.incidentId);
    expect(upgraded.priority).toBe('critical');
    expect(upgraded.etaMinutes).toBe(20);
  });

  it('falls back to deterministic triage when the LLM is down', async () => {
    const app = createApp({
      llmClient: {
        generateContent: vi.fn().mockRejectedValue(new Error('LLM unavailable')),
      },
      geocoder: noGeocode,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'fallback-c1',
      text: 'Gajuwaka lo current ledu',
    });

    expect(first.status).toBe(200);
    expect(first.body.safety).toBe(false);
    expect(first.body.incidentId).toBeNull();
    expect(first.body.reply).toContain('Gajuwaka Junction');
    expect(first.body.reply).toMatch(/Oke intika/);
    expect(await Incident.countDocuments()).toBe(0);

    const second = await answerTriage(app, 'fallback-c1', [
      'motham street',
      '1 hour',
      'ledu',
    ]);

    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeTruthy();
    const incident = await Incident.findById(second.body.incidentId);
    expect(incident.type).toBe('power_outage');
    expect(incident.landmarkText).toBe('Gajuwaka Junction');
    expect(incident.triageAnswers).toHaveLength(3);
  });

  it('asks for the area in the deterministic fallback when the landmark is missing', async () => {
    const app = createApp({
      llmClient: {
        generateContent: vi.fn().mockRejectedValue(new Error('LLM unavailable')),
      },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'fallback-c2',
      text: 'current ledu',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply).toMatch(/landmark|area/i);
  });

  it('returns a helpful reply in the fallback when the problem type is unclear', async () => {
    const app = createApp({
      llmClient: {
        generateContent: vi.fn().mockRejectedValue(new Error('LLM unavailable')),
      },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'fallback-c3',
      text: 'hello there',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply.length).toBeGreaterThan(10);
    expect(res.body.reply).toMatch(/current|water|drain/i);
  });

  it('replies in Telugu script when the caller writes Telugu', async () => {
    const app = createApp({
      llmClient: createLlm(
        mockCreateIncidentCall('power_outage', 'గాజువాక'),
        textReply('Gajuwaka Junction — ఒకే ఇంటికా లేదా మొత్తం వీధికా?'),
        textReply('ఎప్పటి నుండి కరెంట్ లేదు?'),
        textReply('స్పార్క్ లేదా కాలిన వాసన ఉందా?'),
        textReply('సమస్య: కరెంట్ లేకపోవడం. Idi correct ena? (అవును / కాదు)')
      ),
      geocoder: noGeocode,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'telugu-c1',
      text: 'గాజువాకలో కరెంట్ లేదు',
    });

    expect(first.status).toBe(200);
    expect(first.body.incidentId).toBeNull();
    expect(first.body.reply).toContain('Gajuwaka Junction');
    expect(first.body.reply).toMatch(/ఒకే ఇంటికా/);

    let session = await Session.findOne({ callerId: 'telugu-c1' });
    expect(session.language).toBe('te');

    await request(app).post('/api/turn').send({ callerId: 'telugu-c1', text: 'మొత్తం వీధి' });
    await request(app).post('/api/turn').send({ callerId: 'telugu-c1', text: '2 గంటలు' });
    await request(app).post('/api/turn').send({ callerId: 'telugu-c1', text: 'లేదు' });
    const second = await request(app).post('/api/turn').send({
      callerId: 'telugu-c1',
      text: 'అవును',
    });

    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeTruthy();
    expect(second.body.reply).toMatch(/నమోదు/);
  });

  it('retries landmark lookup on the full caller text when the LLM extracts a wrong place', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce(
        mockCreateIncidentCall('power_outage', 'Atlantis Underwater Mall')
      )
      .mockResolvedValueOnce(
        textReply('Duvvada Railway Gate — Oke intika leda motham veedhika?')
      );

    const app = createApp({
      llmClient: { generateContent: mockGenerateContent },
      geocoder: noGeocode,
    });

    const res = await request(app).post('/api/turn').send({
      callerId: 'retry-c1',
      text: 'Duvvada railway gate pakkana current ledu',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply).toContain('Duvvada Railway Gate');
    expect(await Incident.countDocuments()).toBe(0);
  });
});
