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

function sit(overrides = {}) {
  return {
    liveWire: 'no',
    electricityNearWater: 'no',
    fallenPole: 'no',
    fallenTree: 'no',
    pipeBurst: 'no',
    flooding: 'no',
    blockedDrain: 'no',
    powerOut: 'no',
    sparking: 'no',
    fire: 'no',
    gasLeak: 'no',
    canalBreach: 'no',
    roadDamage: 'no',
    garbage: 'no',
    deadAnimal: 'no',
    injured: 'no',
    trapped: 'no',
    notes: '',
    location: '',
    ...overrides,
  };
}

function toolCall(type, landmarkText, situation) {
  const args = { type, landmarkText, situation };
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

function updateCall(args) {
  return {
    functionCalls: [{ name: 'updateSituation', args }],
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ functionCall: { name: 'updateSituation', args } }],
        },
      },
    ],
  };
}

function createLlm(...responses) {
  const generateContent = vi.fn();
  for (const response of responses) {
    generateContent.mockResolvedValueOnce(response);
  }
  return { generateContent };
}

const noGeocode = async () => null;

describe('Stage 12.8: context-aware conversation and memory', () => {
  it('runs a 6-turn Telugu call with a short answer, correction, caller question and second complaint without repeating questions', async () => {
    const llmClient = createLlm(
      // Turn 1: report + first question
      toolCall('power_outage', 'గాజువాక', sit({ powerOut: 'yes' })),
      updateCall({
        situation: sit({ powerOut: 'yes' }),
        nextFact: 'scope',
        reply:
          'గాజువాకలో కరెంట్ లేదు అని చెప్పారు. ఒకే ఇంటికా లేదా మొత్తం వీధికా?',
      }),
      // Turn 2: short answer + next question
      updateCall({
        situation: sit({ powerOut: 'yes' }),
        nextFact: 'since_when',
        reply: 'సరే, ఎప్పటి నుండి కరెంట్ లేదు?',
      }),
      // Turn 3: correction + next question
      updateCall({
        situation: sit({ powerOut: 'yes' }),
        nextFact: 'sparks_or_smell',
        reply: 'సరే, స్పార్క్ లేదా కాలిన వాసన ఉందా?',
      }),
      // Turn 4: caller question -> summary confirmation
      updateCall({
        situation: sit({ powerOut: 'yes' }),
        reply:
          'సమస్య: కరెంట్ లేకపోవడం, గాజువాక జంక్షన్. ఇది సరైనదేనా? (అవును / కాదు)',
      }),
      // Turn 6: second complaint (water leak)
      toolCall('water_leak', 'MVP Colony', sit({ pipeBurst: 'yes' })),
      updateCall({
        situation: sit({ pipeBurst: 'yes' }),
        nextFact: 'how_much',
        reply: 'MVP Colony లో వాటర్ లీక్ అన్నారు. లీక్ ఎంత ఎక్కువగా ఉంది?',
      })
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    // Turn 1
    const t1 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'గాజువాకలో కరెంట్ లేదు',
    });
    expect(t1.body.reply).toContain('ఒకే ఇంటికా లేదా మొత్తం వీధికా?');
    expect(t1.body.incidentId).toBeNull();

    let session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.memory.active).toBe(true);
    expect(session.memory.location.landmarkText).toBe('Gajuwaka Junction');
    expect(session.memory.askedQuestions).toEqual(['scope']);
    expect(session.memory.summary).toBe('గాజువాకలో కరెంట్ లేదు');
    expect(session.language).toBe('te');

    // Turn 2: short answer
    const t2 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'మొత్తం వీధి',
    });
    expect(t2.body.reply).toContain('ఎప్పటి నుండి కరెంట్ లేదు?');
    session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.triage.facts.scope).toBe('మొత్తం వీధి');
    expect(session.memory.askedQuestions).toEqual(['scope', 'since_when']);

    // Turn 3: correction
    const t3 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'కాదు, రెండు గంటలు కాదు, ఐదు గంటలు',
    });
    expect(t3.body.reply).toContain('స్పార్క్ లేదా కాలిన వాసన ఉందా?');
    session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.triage.facts.since_when).toBe(
      'కాదు, రెండు గంటలు కాదు, ఐదు గంటలు'
    );
    expect(session.memory.askedQuestions).toEqual([
      'scope',
      'since_when',
      'sparks_or_smell',
    ]);

    // Turn 4: caller question (answered from stored data first, then summary)
    const t4 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'ఎప్పుడు వస్తారు?',
    });
    expect(t4.body.reply).toContain('ఇంకా రిపోర్ట్ నమోదు కాలేదు');
    expect(t4.body.reply).toContain('ఇది సరైనదేనా?');
    expect(t4.body.reply).not.toContain('ఒకే ఇంటికా');
    session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.triage.askedFacts).toEqual([
      'scope',
      'since_when',
      'sparks_or_smell',
    ]);
    expect(session.triage.stage).toBe('confirming');

    // Turn 5: confirm -> incident created, complaint memory reset
    const t5 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'అవును',
    });
    expect(t5.body.incidentId).toBeTruthy();
    expect(t5.body.reply).toMatch(/నమోదు/);
    session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.memory.active).toBe(false);
    expect(session.memory.askedQuestions).toEqual([]);
    expect(session.memory.incidentId.toString()).toBe(t5.body.incidentId);

    // Turn 6: second complaint starts fresh
    const t6 = await request(app).post('/api/turn').send({
      callerId: 'telugu-6',
      text: 'MVP colony లో వాటర్ లీక్ ఉంది',
    });
    expect(t6.body.incidentId).toBeNull();
    expect(t6.body.reply).toContain('లీక్ ఎంత ఎక్కువగా ఉంది?');
    session = await Session.findOne({ callerId: 'telugu-6' });
    expect(session.triage.type).toBe('water_leak');
    expect(session.triage.askedFacts).toEqual(['how_much']);
    expect(session.memory.active).toBe(true);
    expect(session.memory.askedQuestions).toEqual(['how_much']);
    expect(session.memory.situation.pipeBurst).toBe('yes');
    expect(session.memory.incidentId).toBeNull();

    // No question repeated across the whole call.
    const allAsked = [
      'scope',
      'since_when',
      'sparks_or_smell',
      'how_much',
    ];
    expect(new Set(allAsked).size).toBe(allAsked.length);
    const replies = [t1, t2, t3, t4, t5, t6].map((r) => r.body.reply);
    const questionTexts = replies
      .flatMap((reply) => reply.split(/(?<=[?।])/))
      .map((s) => s.trim())
      .filter((s) => s.endsWith('?'));
    expect(new Set(questionTexts).size).toBe(questionTexts.length);

    // Gemini received complaint memory plus recent messages.
    const memoryCalls = llmClient.generateContent.mock.calls.filter(([args]) =>
      String(args?.systemInstruction || '').includes('Complaint memory')
    );
    expect(memoryCalls.length).toBeGreaterThan(0);
    const t3Call = memoryCalls.find(([args]) =>
      String(args?.systemInstruction || '').includes('మొత్తం వీధి')
    );
    expect(t3Call).toBeTruthy();
    expect(t3Call[0].systemInstruction).toContain('questionsAlreadyAsked');
    expect(
      t3Call[0].contents.some((c) =>
        (c.parts || []).some((p) => p.text === 'గాజువాకలో కరెంట్ లేదు')
      )
    ).toBe(true);
  });

  it('answers a caller question from stored incident data first and continues triage', async () => {
    const llmClient = createLlm(
      toolCall(
        'live_wire_water',
        'Duvvada',
        sit({ liveWire: 'yes', electricityNearWater: 'yes' })
      ),
      updateCall({
        situation: sit({ liveWire: 'yes', electricityNearWater: 'yes' }),
        nextFact: 'anyone_hurt',
        reply: 'Duvvada Railway Gate — Evarikaina gayam ayyinda?',
      }),
      updateCall({
        situation: sit({ liveWire: 'yes', electricityNearWater: 'yes' }),
        nextFact: 'water_touching_wire',
        reply: 'నీరు వైర్‌ని తాకుతోందా?',
      })
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'q-1',
      text: 'Duvvada lo live wire water lo padindi',
    });
    expect(t1.body.incidentId).toBeTruthy();

    const t2 = await request(app).post('/api/turn').send({
      callerId: 'q-1',
      text: 'ఎప్పుడు వస్తారు?',
    });
    expect(t2.status).toBe(200);
    expect(t2.body.reply).toContain('20');
    expect(t2.body.reply).toContain('నీరు వైర్‌ని తాకుతోందా?');

    const session = await Session.findOne({ callerId: 'q-1' });
    expect(session.triage.askedFacts).toEqual([
      'anyone_hurt',
      'water_touching_wire',
    ]);
    expect(session.memory.askedQuestions).toEqual([
      'anyone_hurt',
      'water_touching_wire',
    ]);
  });

  it('applies a correction to memory and tickets without removing completed work', async () => {
    const llmClient = createLlm(
      toolCall(
        'live_wire_water',
        'Duvvada',
        sit({ liveWire: 'yes', electricityNearWater: 'yes', flooding: 'yes' })
      ),
      updateCall({
        situation: sit({
          liveWire: 'yes',
          electricityNearWater: 'yes',
          flooding: 'yes',
        }),
        nextFact: 'anyone_hurt',
        reply: 'Duvvada Railway Gate — Evarikaina gayam ayyinda?',
      }),
      updateCall({
        situation: sit({
          liveWire: 'yes',
          electricityNearWater: 'no',
          flooding: 'no',
        }),
        nextFact: 'people_nearby',
        reply: 'సరే, సరిచేశాను. దగ్గరలో జనం ఉన్నారా?',
      })
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 'corr-1',
      text: 'Duvvada lo live wire, flood kuda undi',
    });
    const incidentId = t1.body.incidentId;
    expect(incidentId).toBeTruthy();

    const tickets = await Ticket.find({ incidentId }).sort({ step: 1 });
    const cordon = tickets.find((t) => t.key === 'cordon');
    const drain = tickets.find((t) => t.key === 'drain');
    expect(drain).toBeTruthy();
    expect((await request(app).post(`/api/tickets/${cordon._id}/done`)).status).toBe(200);

    const t2 = await request(app).post('/api/turn').send({
      callerId: 'corr-1',
      text: 'flooding ledu, water wire ni touch avvatledu',
    });
    expect(t2.status).toBe(200);
    expect(t2.body.reply).toContain('సరిచేశాను');

    const incident = await Incident.findById(incidentId);
    expect(incident.situation.flooding).toBe('no');
    expect(incident.situation.electricityNearWater).toBe('no');

    const after = await Ticket.find({ incidentId }).sort({ step: 1 });
    const cordonAfter = after.find((t) => t.key === 'cordon');
    const drainAfter = after.find((t) => t.key === 'drain');
    expect(cordonAfter.status).toBe('done');
    expect(drainAfter).toBeTruthy();
    expect(drainAfter.status).toBe('locked');

    const session = await Session.findOne({ callerId: 'corr-1' });
    expect(session.memory.situation.flooding).toBe('no');
    expect(session.memory.askedQuestions).toContain('people_nearby');
  });

  it('returns saved messages and memory for a caller so a reload can continue the same call', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka', sit({ powerOut: 'yes' })),
      updateCall({
        situation: sit({ powerOut: 'yes' }),
        nextFact: 'scope',
        reply: 'Gajuwaka Junction — Oke intika leda motham veedhika?',
      })
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    await request(app).post('/api/turn').send({
      callerId: 'reload-1',
      text: 'Gajuwaka lo current ledu',
    });

    const res = await request(app).get('/api/session/reload-1');
    expect(res.status).toBe(200);
    expect(res.body.messages).toHaveLength(2);
    expect(res.body.messages[0]).toEqual({
      role: 'user',
      text: 'Gajuwaka lo current ledu',
    });
    expect(res.body.memory.active).toBe(true);
    expect(res.body.memory.askedQuestions).toEqual(['scope']);
    expect(res.body.memory.location.landmarkText).toBe('Gajuwaka Junction');
    expect(res.body.memory.summary).toBe('Gajuwaka lo current ledu');
  });
});
