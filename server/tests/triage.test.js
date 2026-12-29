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
import { SAFETY_ADVICE, URGENT_DANGER_WARNING } from '../src/services/triage.js';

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

function toolCall(type, landmarkText, facts = []) {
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

describe('Stage 11.5 triage conversation (multi-turn, all five types)', () => {
  it('power_outage: asks 3 questions, never the 4th, summarises, confirms once, saves answers', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka'),
      textReply('Gajuwaka Junction power outage ani chepparu. Oke intika leda motham veedhika?'),
      textReply('Sare, eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?'),
      textReply('Problem: power outage at Gajuwaka Junction. Idi correct ena? (Avunu / Ledu)')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-power',
      text: 'Gajuwaka lo current ledu',
    });
    expect(t1.status).toBe(200);
    expect(t1.body.reply).toContain('Oke intika leda motham veedhika?');
    expect(t1.body.reply).toContain(SAFETY_ADVICE.power_outage.tenglish);
    expect(t1.body.incidentId).toBeNull();
    expect(await Incident.countDocuments()).toBe(0);

    let session = await Session.findOne({ callerId: 'triage-power' });
    expect(session.triage.questionCount).toBe(1);
    expect(session.triage.askedFacts).toEqual(['scope']);
    expect(session.triage.lastAskedFact).toBe('scope');
    expect(session.draft.awaiting).toBe('triage');

    const t2 = await request(app).post('/api/turn').send({
      callerId: 'triage-power',
      text: 'motham street',
    });
    expect(t2.body.reply).toContain('eppati nundi');
    session = await Session.findOne({ callerId: 'triage-power' });
    expect(session.triage.facts.scope).toBe('motham street');
    expect(session.triage.askedFacts).toEqual(['scope', 'since_when']);

    const t3 = await request(app).post('/api/turn').send({
      callerId: 'triage-power',
      text: '2 hours nundi',
    });
    expect(t3.body.reply).toContain('Spark leda kaalina vaasana unda?');
    session = await Session.findOne({ callerId: 'triage-power' });
    expect(session.triage.facts.since_when).toBe('2 hours nundi');
    expect(session.triage.askedFacts).toEqual([
      'scope',
      'since_when',
      'sparks_or_smell',
    ]);
    expect(session.triage.questionCount).toBe(3);

    const t4 = await request(app).post('/api/turn').send({
      callerId: 'triage-power',
      text: 'ledu',
    });
    expect(t4.body.reply).toContain('Idi correct ena?');
    session = await Session.findOne({ callerId: 'triage-power' });
    expect(session.triage.stage).toBe('confirming');
    expect(session.draft.awaiting).toBe('summary_confirm');
    expect(session.triage.askedFacts).not.toContain('medical_equipment');
    expect(await Incident.countDocuments()).toBe(0);

    const t5 = await request(app).post('/api/turn').send({
      callerId: 'triage-power',
      text: 'avunu',
    });
    expect(t5.status).toBe(200);
    expect(t5.body.incidentId).toBeTruthy();
    expect(t5.body.reply).toMatch(/mock ETA/i);

    const incident = await Incident.findById(t5.body.incidentId);
    expect(incident.type).toBe('power_outage');
    expect(incident.landmarkText).toBe('Gajuwaka Junction');
    expect(incident.triageAnswers).toHaveLength(3);
    expect(incident.triageAnswers.map((a) => a.fact)).toEqual([
      'scope',
      'since_when',
      'sparks_or_smell',
    ]);
    expect(incident.triageAnswers[0]).toMatchObject({
      fact: 'scope',
      answer: 'motham street',
    });
    expect(incident.triageAnswers[0].question).toContain('Oke intika');
    expect(await Ticket.countDocuments({ incidentId: incident._id })).toBe(1);
  });

  it('water_leak: skips facts the caller already gave and asks the rest', async () => {
    const llmClient = createLlm(
      toolCall('water_leak', 'MVP Colony', [
        { fact: 'how_much', answer: 'chala ekkuva' },
      ]),
      textReply('Idi sthambham leda wire daggara unda?'),
      textReply('Taage neeru murikiga unda?'),
      textReply('Problem: water leak at MVP Colony Sector 4. Idi correct ena?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-water',
      text: 'MVP colony lo water leak, chala ekkuva undi',
    });
    expect(t1.status).toBe(200);
    expect(t1.body.reply).toContain('sthambham leda wire daggara unda?');
    expect(t1.body.reply).toContain(SAFETY_ADVICE.water_leak.tenglish);

    let session = await Session.findOne({ callerId: 'triage-water' });
    expect(session.triage.facts.how_much).toBe('chala ekkuva');
    expect(session.triage.askedFacts).toEqual(['near_pole_or_wire']);
    expect(session.triage.questionCount).toBe(1);

    await request(app).post('/api/turn').send({ callerId: 'triage-water', text: 'ledu' });
    await request(app).post('/api/turn').send({ callerId: 'triage-water', text: 'avunu' });
    const t4 = await request(app).post('/api/turn').send({
      callerId: 'triage-water',
      text: 'avunu',
    });
    expect(t4.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(t4.body.incidentId);
    expect(incident.type).toBe('water_leak');
    expect(incident.triageAnswers).toHaveLength(3);
    expect(incident.triageAnswers.map((a) => a.fact)).toEqual([
      'how_much',
      'near_pole_or_wire',
      'drinking_water_dirty',
    ]);
  });

  it('blocked_drain: asks its three questions, confirms, saves answers and tickets', async () => {
    const llmClient = createLlm(
      toolCall('blocked_drain', 'Sheela Nagar'),
      textReply('Neeru illaloki vastonda?'),
      textReply('Manhole terichi unda?'),
      textReply('Idi current wire leda sthambham daggara unda?'),
      textReply('Problem: blocked drain at Sheela Nagar Signal. Idi correct ena?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-drain',
      text: 'Sheela Nagar lo drain block avutundi',
    });
    expect(t1.body.reply).toContain('Neeru illaloki vastonda?');
    expect(t1.body.reply).toContain(SAFETY_ADVICE.blocked_drain.tenglish);
    expect(t1.body.incidentId).toBeNull();

    await request(app).post('/api/turn').send({ callerId: 'triage-drain', text: 'avunu' });
    await request(app).post('/api/turn').send({ callerId: 'triage-drain', text: 'ledu' });
    await request(app).post('/api/turn').send({ callerId: 'triage-drain', text: 'ledu' });
    const confirmTurn = await request(app).post('/api/turn').send({
      callerId: 'triage-drain',
      text: 'avunu',
    });
    expect(confirmTurn.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(confirmTurn.body.incidentId);
    expect(incident.type).toBe('blocked_drain');
    expect(incident.triageAnswers.map((a) => a.fact)).toEqual([
      'water_entering_homes',
      'open_manhole',
      'near_electricity',
    ]);
    const drainTickets = await Ticket.find({ incidentId: incident._id });
    expect(drainTickets.some((t) => t.department === 'drainage')).toBe(true);
    expect(drainTickets.some((t) => t.key === 'drain')).toBe(true);
  });

  it('live_wire_water (danger): creates the ticket as soon as the location is known and keeps asking', async () => {
    const llmClient = createLlm(
      toolCall('live_wire_water', 'Duvvada'),
      textReply('Akkada janam unnara?'),
      textReply('Water wire ni thaakutunda?'),
      textReply('Daggarlo janam unnara?'),
      textReply('Problem: live wire in water at Duvvada Railway Gate. Ticket create ayindi.')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-livewire',
      text: 'Duvvada railway gate pakkana live wire water lo padindi',
    });
    expect(t1.status).toBe(200);
    expect(t1.body.safety).toBe(true);
    expect(t1.body.reply).toContain(URGENT_DANGER_WARNING.tenglish);
    expect(t1.body.reply).toContain('Akkada janam unnara?');

    const incidentId = t1.body.incidentId;
    expect(incidentId).toBeTruthy();
    const incident = await Incident.findById(incidentId);
    expect(incident.type).toBe('live_wire_water');
    expect(incident.priority).toBe('critical');
    const liveTickets = await Ticket.find({ incidentId: incident._id });
    expect(liveTickets.map((t) => t.key)).toEqual([
      'cordon',
      'isolate',
      'repair_lines',
      'restore_power',
    ]);

    let session = await Session.findOne({ callerId: 'triage-livewire' });
    expect(session.triage.danger).toBe(true);
    expect(session.triage.askedFacts).toEqual(['anyone_hurt']);

    // Answer Q1: anyone hurt?
    await request(app).post('/api/turn').send({
      callerId: 'triage-livewire',
      text: 'ledu evariki gayam ledu',
    });
    // Q2: water touching wire?
    await request(app).post('/api/turn').send({
      callerId: 'triage-livewire',
      text: 'water wire ni thaakutundi',
    });
    // Q3: people nearby? -> then danger summary
    const t4 = await request(app).post('/api/turn').send({
      callerId: 'triage-livewire',
      text: 'janam ledu',
    });
    expect(t4.body.reply).toContain('Ticket create ayindi');

    const updated = await Incident.findById(incidentId);
    expect(updated.triageAnswers).toHaveLength(3);
    expect(updated.triageAnswers.map((a) => a.fact)).toEqual([
      'anyone_hurt',
      'water_touching_wire',
      'people_nearby',
    ]);
    expect(updated.triageAnswers[0].answer).toBe('ledu evariki gayam ledu');

    session = await Session.findOne({ callerId: 'triage-livewire' });
    expect(session.triage.stage).toBeNull();
  });

  it('fallen_pole (danger): creates the ticket immediately at the known location and asks its three facts', async () => {
    const llmClient = createLlm(
      toolCall('fallen_pole', 'Pendurthi'),
      textReply('Wires kinda padi spark avutunnaya?'),
      textReply('Road block ayyinda?'),
      textReply('Evaraina chikkukunnara?'),
      textReply('Problem: fallen pole at Pendurthi Railway Station. Ticket create ayindi.')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-pole',
      text: 'Pendurthi lo pole padindi',
    });
    expect(t1.status).toBe(200);
    expect(t1.body.reply).toContain('Wires kinda padi spark avutunnaya?');
    expect(t1.body.reply).toContain(SAFETY_ADVICE.fallen_pole.tenglish);
    expect(t1.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(t1.body.incidentId);
    expect(incident.type).toBe('fallen_pole');
    expect(incident.priority).toBe('critical');
    expect(incident.locationStatus).toBe('resolved');

    await request(app).post('/api/turn').send({ callerId: 'triage-pole', text: 'avunu' });
    await request(app).post('/api/turn').send({ callerId: 'triage-pole', text: 'ledu' });
    const last = await request(app).post('/api/turn').send({
      callerId: 'triage-pole',
      text: 'ledu',
    });
    expect(last.body.reply).toContain('Ticket create ayindi');

    const updated = await Incident.findById(t1.body.incidentId);
    expect(updated.triageAnswers.map((a) => a.fact)).toEqual([
      'wires_down_sparking',
      'road_blocked',
      'anyone_trapped',
    ]);
  });

  it('a new danger mid-triage warns again, raises priority and creates the ticket immediately', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka'),
      textReply('Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-newdanger',
      text: 'Gajuwaka lo current ledu',
    });
    expect(t1.body.incidentId).toBeNull();
    expect(await Incident.countDocuments()).toBe(0);

    const t2 = await request(app).post('/api/turn').send({
      callerId: 'triage-newdanger',
      text: 'spark avutundi, kaalina vaasana undi',
    });
    expect(t2.status).toBe(200);
    expect(t2.body.reply).toContain(URGENT_DANGER_WARNING.tenglish);
    expect(t2.body.incidentId).toBeTruthy();

    const incident = await Incident.findById(t2.body.incidentId);
    expect(incident.priority).toBe('critical');
    expect(incident.etaMinutes).toBe(20);

    const session = await Session.findOne({ callerId: 'triage-newdanger' });
    expect(session.triage.danger).toBe(true);
  });

  it('works when Gemini is down: approved safety advice plus the fixed question is still returned', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka'),
      new Error('Gemini down')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'triage-offline',
      text: 'Gajuwaka lo current ledu',
    });
    expect(t1.status).toBe(200);
    expect(t1.body.reply).toContain(SAFETY_ADVICE.power_outage.tenglish);
    expect(t1.body.reply).toContain('Oke intika leda motham veedhika?');
    expect(await Incident.countDocuments()).toBe(0);
  });
});
