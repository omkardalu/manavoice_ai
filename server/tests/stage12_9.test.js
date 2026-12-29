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
import { SAFETY_WARNING_TE } from '../src/services/safety.js';
import { detectDanger, isNegativeInjury } from '../src/services/triage.js';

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

const WARNING_RE = /ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి।/;

describe('Stage 12.9: safety warning appears exactly once', () => {
  it('sets injured = no for "ఎవరికీ గాయం కాలేదు" and does not treat it as danger', () => {
    expect(isNegativeInjury('ఎవరికీ గాయం కాలేదు')).toBe(true);
    expect(detectDanger('ఎవరికీ గాయం కాలేదు')).toBe(false);
  });

  it('shows the warning exactly once over three turns even when Gemini repeats it', async () => {
    // A mock Gemini that also writes the warning in every reply.
    const warningText = SAFETY_WARNING_TE;
    const geminiWarning =
      'ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి. షాక్ తగిలిన వారిని ముట్టుకోకండి. వెంటనే 112కి కాల్ చేయండి.';

    const generateContent = vi
      .fn()
      // Turn 1: createIncident + triage question (with the warning written by Gemini).
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: {
              type: 'live_wire_water',
              landmarkText: 'దువ్వాడ',
              situation: {
                liveWire: 'yes',
                electricityNearWater: 'yes',
                blockedDrain: 'yes',
                flooding: 'yes',
                injured: 'unknown',
              },
            },
          },
        ],
        candidates: [],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'updateSituation',
            args: {
              situation: {
                liveWire: 'yes',
                electricityNearWater: 'yes',
                blockedDrain: 'yes',
                flooding: 'yes',
              },
              nextFact: 'water_touching_wire',
              reply: `${geminiWarning} నీరు వైర్‌ని తాకుతోందా?`,
            },
          },
        ],
        candidates: [],
      })
      // Turn 2: answer + next question (with the warning again).
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'updateSituation',
            args: {
              situation: {
                liveWire: 'yes',
                electricityNearWater: 'yes',
                blockedDrain: 'yes',
                flooding: 'yes',
              },
              nextFact: 'anyone_hurt',
              reply: `${geminiWarning} ఎవరికైనా గాయం అయ్యిందా?`,
            },
          },
        ],
        candidates: [],
      })
      // Turn 3: injury denied (with the warning again).
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'updateSituation',
            args: {
              situation: {
                liveWire: 'yes',
                electricityNearWater: 'yes',
                blockedDrain: 'yes',
                flooding: 'yes',
                injured: 'no',
              },
              nextFact: 'people_nearby',
              reply: `${geminiWarning} దగ్గరలో జనం ఉన్నారా?`,
            },
          },
        ],
        candidates: [],
      });

    const app = createApp({
      llmClient: { generateContent },
      geocoder: async () => null,
    });

    const turns = [
      'దువ్వాడలో మ్యాన్‌హోల్ బ్లాక్ అయి నీరు చేరింది, కరెంట్ వైర్ నీటిలో పడింది',
      'నీటిని వైర్ తాకుతుంది',
      'ఎవరికీ గాయం కాలేదు',
    ];

    const replies = [];
    for (let i = 0; i < turns.length; i += 1) {
      const res = await request(app).post('/api/turn').send({
        callerId: 's129-1',
        text: turns[i],
      });
      expect(res.status).toBe(200);
      replies.push(res.body.reply);
    }

    const warning = warningText;
    const totalWarnings = replies.reduce(
      (sum, r) => sum + (r.split(warning).length - 1),
      0
    );
    expect(totalWarnings).toBe(1);
    expect(replies[0]).toContain(warning);
    expect(replies[1]).not.toContain(warning);
    expect(replies[2]).not.toContain(warning);

    // Injury was recorded as no and the incident keeps the danger state.
    const session = await Session.findOne({ callerId: 's129-1' });
    expect(session.situation.injured).toBe('no');
    const incident = await Incident.findOne({ reporters: 's129-1' });
    expect(incident).toBeTruthy();
    expect(incident.situation.injured).toBe('no');
    expect(incident.situation.liveWire).toBe('yes');
    expect(incident.priority).toBe('critical');
  });
});
