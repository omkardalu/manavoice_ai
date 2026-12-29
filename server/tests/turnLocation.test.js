import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Landmark } from '../src/models/Landmark.js';
import { Session } from '../src/models/Session.js';
import { Ticket } from '../src/models/Ticket.js';
import { seedLandmarks } from '../src/seed.js';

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

function toolCall(type, landmarkText) {
  return {
    functionCalls: [{ name: 'createIncident', args: { type, landmarkText } }],
    candidates: [
      {
        content: {
          role: 'model',
          parts: [
            { functionCall: { name: 'createIncident', args: { type, landmarkText } } },
          ],
        },
      },
    ],
  };
}

function textReply(text) {
  return {
    functionCalls: [],
    candidates: [
      { content: { role: 'model', parts: [{ text }] } },
    ],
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

function noGeocode() {
  return vi.fn().mockResolvedValue(null);
}

describe('Stage 11.4 unknown locations through POST /api/turn', () => {
  it('geocodes an unseeded place, confirms with the caller, then creates a geocoded incident', async () => {
    const geocoder = vi.fn().mockResolvedValue({
      lat: 17.74,
      lng: 83.31,
      name: 'Kambalakonda',
      displayName: 'Kambalakonda, Visakhapatnam, India',
    });
    const app = createApp({
      llmClient: createLlm(
        toolCall('power_outage', 'Kambalakonda'),
        textReply('Kambalakonda — Oke intika leda motham veedhika?'),
        textReply('Eppati nundi current ledu?'),
        textReply('Spark leda kaalina vaasana unda?'),
        textReply('Problem: power outage at Kambalakonda. Idi correct ena?')
      ),
      geocoder,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'geo-1',
      text: 'Kambalakonda lo current ledu',
    });

    expect(first.status).toBe(200);
    expect(first.body.incidentId).toBeNull();
    expect(first.body.reply).toContain('Kambalakonda');
    expect(geocoder).toHaveBeenCalledWith('Kambalakonda');
    expect(await Incident.countDocuments()).toBe(0);

    const session = await Session.findOne({ callerId: 'geo-1' });
    expect(session.draft.awaiting).toBe('confirm');
    expect(session.draft.source).toBe('geocoded');
    expect(session.draft.lat).toBe(17.74);
    expect(session.draft.lng).toBe(83.31);

    const geoConfirm = await request(app).post('/api/turn').send({
      callerId: 'geo-1',
      text: 'avunu',
    });
    expect(geoConfirm.status).toBe(200);
    expect(geoConfirm.body.incidentId).toBeNull();
    expect(geoConfirm.body.reply).toContain('Oke intika');

    const afterGeo = await Session.findOne({ callerId: 'geo-1' });
    expect(afterGeo.draft.awaiting).toBe('triage');
    expect(afterGeo.draft.source).toBe('geocoded');
    expect(await Incident.countDocuments()).toBe(0);

    await request(app).post('/api/turn').send({ callerId: 'geo-1', text: 'motham street' });
    await request(app).post('/api/turn').send({ callerId: 'geo-1', text: '2 hours' });
    const summaryTurn = await request(app).post('/api/turn').send({
      callerId: 'geo-1',
      text: 'ledu',
    });
    expect(summaryTurn.body.reply).toContain('Idi correct ena?');

    const second = await request(app).post('/api/turn').send({
      callerId: 'geo-1',
      text: 'avunu',
    });

    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeTruthy();
    expect(second.body.reply).toMatch(/mock ETA/i);

    const incident = await Incident.findById(second.body.incidentId);
    expect(incident.type).toBe('power_outage');
    expect(incident.locationStatus).toBe('geocoded');
    expect(incident.lat).toBe(17.74);
    expect(incident.lng).toBe(83.31);
    expect(incident.landmarkId).toBeNull();
    expect(incident.feederId).toBeNull();
    expect(incident.reporters).toEqual(['geo-1']);
    expect(incident.triageAnswers).toHaveLength(3);

    const tickets = await Ticket.find({ incidentId: incident._id });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].status).toBe('ready');

    const after = await Session.findOne({ callerId: 'geo-1' });
    expect(after.draft.awaiting).toBeNull();
  });

  it('asks once for a nearby landmark when geocoding fails, then creates needs_review with exact words and tickets', async () => {
    const geocoder = noGeocode();
    const app = createApp({
      llmClient: createLlm(toolCall('power_outage', 'Mystery Colony')),
      geocoder,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'review-1',
      text: 'Mystery Colony lo current ledu',
    });

    expect(first.status).toBe(200);
    expect(first.body.incidentId).toBeNull();
    expect(first.body.reply).toMatch(/landmark/i);
    expect(await Incident.countDocuments()).toBe(0);
    expect(geocoder).toHaveBeenCalledTimes(1);

    const waiting = await Session.findOne({ callerId: 'review-1' });
    expect(waiting.draft.awaiting).toBe('nearby');
    expect(waiting.draft.nearbyAsked).toBe(true);
    expect(waiting.draft.originalText).toBe('Mystery Colony lo current ledu');

    const second = await request(app).post('/api/turn').send({
      callerId: 'review-1',
      text: 'Mystery Colony',
    });

    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeTruthy();
    expect(second.body.reply).toMatch(/needs review/i);

    const incident = await Incident.findById(second.body.incidentId);
    expect(incident.locationStatus).toBe('needs_review');
    expect(incident.landmarkText).toBe('Mystery Colony lo current ledu');
    expect(incident.landmarkId).toBeNull();
    expect(incident.feederId).toBeNull();
    expect(incident.type).toBe('power_outage');

    const tickets = await Ticket.find({ incidentId: incident._id });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].status).toBe('ready');

    const after = await Session.findOne({ callerId: 'review-1' });
    expect(after.draft.awaiting).toBeNull();
  });

  it('uses a nearby landmark reply after geocoding fails to resolve the incident', async () => {
    const app = createApp({
      llmClient: createLlm(
        toolCall('water_leak', 'Nowhere Nagar'),
        textReply('Simhachalam — Leak entha ekkuvaga undi?'),
        textReply('Idi sthambham leda wire daggara unda?'),
        textReply('Taage neeru murikiga unda?'),
        textReply('Problem: water leak at Simhachalam. Idi correct ena?')
      ),
      geocoder: noGeocode(),
    });

    await request(app).post('/api/turn').send({
      callerId: 'nearby-1',
      text: 'Nowhere Nagar lo water leak',
    });

    const second = await request(app).post('/api/turn').send({
      callerId: 'nearby-1',
      text: 'Simhachalam daggara',
    });
    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeNull();
    expect(second.body.reply).toContain('Simhachalam');
    expect(second.body.reply).toContain('Leak entha');

    const simhachalam = await Landmark.findOne({ name: 'Simhachalam' });
    const session = await Session.findOne({ callerId: 'nearby-1' });
    expect(session.draft.awaiting).toBe('triage');
    expect(session.draft.source).toBe('seeded');
    expect(session.draft.landmarkId.toString()).toBe(simhachalam._id.toString());

    await request(app).post('/api/turn').send({ callerId: 'nearby-1', text: 'chala ekkuva' });
    await request(app).post('/api/turn').send({ callerId: 'nearby-1', text: 'ledu' });
    await request(app).post('/api/turn').send({ callerId: 'nearby-1', text: 'avunu' });
    const third = await request(app).post('/api/turn').send({
      callerId: 'nearby-1',
      text: 'avunu',
    });
    expect(third.status).toBe(200);
    expect(third.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(third.body.incidentId);
    expect(incident.landmarkText).toBe('Simhachalam');
    expect(incident.feederId).toBe('MOCK-FDR-SH16');
    expect(incident.locationStatus).toBe('resolved');
    expect(incident.triageAnswers).toHaveLength(3);
  });

  it('dedups geocoded incidents of the same type within 200 m and keeps farther ones separate', async () => {
    const spots = {
      'Spot A': { lat: 17.74, lng: 83.31, name: 'Spot A' },
      'Spot B': { lat: 17.7405, lng: 83.3105, name: 'Spot B' },
      'Spot C': { lat: 17.75, lng: 83.32, name: 'Spot C' },
    };
    const geocoder = vi.fn().mockImplementation(async (q) => spots[q] || null);
    const llmClient = createLlm(
      toolCall('power_outage', 'Spot A'),
      textReply('Spot A — Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?'),
      textReply('Idi correct ena? (Avunu / Ledu)'),
      toolCall('power_outage', 'Spot B'),
      textReply('Spot B — Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?'),
      textReply('Idi correct ena? (Avunu / Ledu)'),
      toolCall('power_outage', 'Spot C'),
      textReply('Spot C — Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?'),
      textReply('Idi correct ena? (Avunu / Ledu)')
    );
    const app = createApp({ llmClient, geocoder });

    async function report(callerId, place) {
      await request(app).post('/api/turn').send({
        callerId,
        text: `${place} lo current ledu`,
      });
      await request(app).post('/api/turn').send({ callerId, text: 'avunu' });
      await request(app).post('/api/turn').send({ callerId, text: 'motham street' });
      await request(app).post('/api/turn').send({ callerId, text: '1 hour' });
      await request(app).post('/api/turn').send({ callerId, text: 'ledu' });
      const confirm = await request(app).post('/api/turn').send({
        callerId,
        text: 'avunu',
      });
      return confirm.body.incidentId;
    }

    const id1 = await report('near-1', 'Spot A');
    const id2 = await report('near-2', 'Spot B');
    const id3 = await report('near-3', 'Spot C');

    expect(id1).toBeTruthy();
    expect(id2).toBe(id1);
    expect(id3).toBeTruthy();
    expect(id3).not.toBe(id1);

    const merged = await Incident.findById(id1);
    expect(merged.households).toBe(2);
    expect([...merged.reporters].sort()).toEqual(['near-1', 'near-2']);
    expect(await Incident.countDocuments()).toBe(2);
  });

  it('never auto-merges needs_review incidents', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Mystery Colony'),
      toolCall('power_outage', 'Mystery Colony')
    );
    const app = createApp({ llmClient, geocoder: noGeocode() });

    async function reportNeedsReview(callerId) {
      await request(app).post('/api/turn').send({
        callerId,
        text: 'Mystery Colony lo current ledu',
      });
      const second = await request(app).post('/api/turn').send({
        callerId,
        text: 'Mystery Colony',
      });
      return second.body.incidentId;
    }

    const id1 = await reportNeedsReview('nr-1');
    const id2 = await reportNeedsReview('nr-2');

    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id2).not.toBe(id1);
    expect(await Incident.countDocuments({ locationStatus: 'needs_review' })).toBe(2);
  });

  it('lets Gemini interpret an unclear confirmation as a location correction', async () => {
    const geocoder = vi.fn().mockResolvedValue({
      lat: 17.74,
      lng: 83.31,
      name: 'Kambalakonda',
    });
    const app = createApp({
      llmClient: createLlm(
        toolCall('power_outage', 'Kambalakonda'),
        toolCall('power_outage', 'Simhachalam'),
        textReply('Simhachalam — Oke intika leda motham veedhika?')
      ),
      geocoder,
    });

    const first = await request(app).post('/api/turn').send({
      callerId: 'correct-1',
      text: 'Kambalakonda lo current ledu',
    });
    expect(first.body.reply).toContain('Kambalakonda');

    const second = await request(app).post('/api/turn').send({
      callerId: 'correct-1',
      text: 'kaadu, Simhachalam daggara',
    });
    expect(second.status).toBe(200);
    expect(second.body.incidentId).toBeNull();
    expect(second.body.reply).toContain('Simhachalam');

    const simhachalam = await Landmark.findOne({ name: 'Simhachalam' });
    const session = await Session.findOne({ callerId: 'correct-1' });
    expect(session.draft.awaiting).toBe('triage');
    expect(session.draft.landmarkId.toString()).toBe(simhachalam._id.toString());
    expect(session.triage.type).toBe('power_outage');
    expect(await Incident.countDocuments()).toBe(0);
  });

  it('keeps the pending draft when Gemini replies with a question to an unclear confirmation', async () => {
    const geocoder = vi.fn().mockResolvedValue({
      lat: 17.74,
      lng: 83.31,
      name: 'Kambalakonda',
    });
    const app = createApp({
      llmClient: createLlm(
        toolCall('power_outage', 'Kambalakonda'),
        textReply('Meeru Kambalakonda ani chepparu, correct aa?'),
        textReply('Oke intika leda motham veedhika?')
      ),
      geocoder,
    });

    await request(app).post('/api/turn').send({
      callerId: 'correct-2',
      text: 'Kambalakonda lo current ledu',
    });

    const second = await request(app).post('/api/turn').send({
      callerId: 'correct-2',
      text: 'hmm enti',
    });
    expect(second.status).toBe(200);
    expect(second.body.reply).toContain('Kambalakonda');

    let session = await Session.findOne({ callerId: 'correct-2' });
    expect(session.draft.awaiting).toBe('confirm');
    expect(session.draft.source).toBe('geocoded');
    expect(session.draft.landmarkText).toBe('Kambalakonda');

    const third = await request(app).post('/api/turn').send({
      callerId: 'correct-2',
      text: 'avunu',
    });
    expect(third.body.incidentId).toBeNull();
    expect(third.body.reply).toContain('Oke intika');
    session = await Session.findOne({ callerId: 'correct-2' });
    expect(session.draft.awaiting).toBe('triage');
  });

  it('corrects the draft deterministically when Gemini is down', async () => {
    const geocoder = vi.fn().mockResolvedValue({
      lat: 17.74,
      lng: 83.31,
      name: 'Kambalakonda',
    });
    const app = createApp({
      llmClient: createLlm(
        toolCall('power_outage', 'Kambalakonda'),
        new Error('LLM down')
      ),
      geocoder,
    });

    await request(app).post('/api/turn').send({
      callerId: 'correct-3',
      text: 'Kambalakonda lo current ledu',
    });

    const second = await request(app).post('/api/turn').send({
      callerId: 'correct-3',
      text: 'kaadu, Simhachalam daggara',
    });
    expect(second.status).toBe(200);
    expect(second.body.reply).toContain('Simhachalam');

    const session = await Session.findOne({ callerId: 'correct-3' });
    expect(session.draft.awaiting).toBe('triage');
    expect(session.draft.landmarkText).toBe('Simhachalam');
  });

  it('lists landmarks and lets the dashboard assign a landmark to a needs_review incident', async () => {
    const app = createApp({
      adminKey: 'admin-secret',
      llmClient: createLlm(toolCall('power_outage', 'Mystery Colony')),
      geocoder: noGeocode(),
    });

    await request(app).post('/api/turn').send({
      callerId: 'assign-1',
      text: 'Mystery Colony lo current ledu',
    });
    const second = await request(app).post('/api/turn').send({
      callerId: 'assign-1',
      text: 'Mystery Colony',
    });
    const incidentId = second.body.incidentId;

    const noKey = await request(app).get('/api/landmarks');
    expect(noKey.status).toBe(401);

    const landmarksRes = await request(app)
      .get('/api/landmarks')
      .set('x-admin-key', 'admin-secret');
    expect(landmarksRes.status).toBe(200);
    const simhachalam = landmarksRes.body.landmarks.find(
      (l) => l.name === 'Simhachalam'
    );
    expect(simhachalam).toBeTruthy();

    const patchNoKey = await request(app)
      .patch(`/api/incidents/${incidentId}/location`)
      .send({ landmarkId: simhachalam._id });
    expect(patchNoKey.status).toBe(401);

    const badId = await request(app)
      .patch(`/api/incidents/${incidentId}/location`)
      .set('x-admin-key', 'admin-secret')
      .send({ landmarkId: 'not-an-id' });
    expect(badId.status).toBe(400);

    const missing = await request(app)
      .patch(`/api/incidents/${incidentId}/location`)
      .set('x-admin-key', 'admin-secret')
      .send({ landmarkId: new mongoose.Types.ObjectId().toString() });
    expect(missing.status).toBe(404);

    const ok = await request(app)
      .patch(`/api/incidents/${incidentId}/location`)
      .set('x-admin-key', 'admin-secret')
      .send({ landmarkId: simhachalam._id });
    expect(ok.status).toBe(200);
    expect(ok.body.incident.locationStatus).toBe('resolved');
    expect(ok.body.incident.landmarkText).toBe('Simhachalam');
    expect(ok.body.incident.feederId).toBe('MOCK-FDR-SH16');
    expect(ok.body.incident.ward).toBe('MOCK-WARD-11');
    expect(ok.body.incident.waterZone).toBe('MOCK-WZ-NORTH-03');
    expect(ok.body.incident.landmarkId).toBe(simhachalam._id);
  });
});
