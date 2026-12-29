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

describe('POST /api/voice/turn', () => {
  it('returns 400 when callerId or audio file is missing', async () => {
    const app = createApp({
      speechService: {
        transcribeAudio: vi.fn(),
        synthesizeSpeech: vi.fn(),
      },
    });

    const missingFile = await request(app)
      .post('/api/voice/turn')
      .field('callerId', 'v1');
    expect(missingFile.status).toBe(400);

    const missingCaller = await request(app)
      .post('/api/voice/turn')
      .attach('audio', Buffer.from('audio-bytes'), {
        filename: 'test.webm',
        contentType: 'audio/webm',
      });
    expect(missingCaller.status).toBe(400);
  });

  it('transcribes audio, reuses safety interception, and returns synthesized audio', async () => {
    const speechService = {
      transcribeAudio: vi.fn().mockResolvedValueOnce({
        transcript: 'వైర్ లో స్పార్క్ వస్తుంది',
        languageCode: 'te-IN',
      }),
      synthesizeSpeech: vi.fn().mockResolvedValueOnce({
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
      }),
    };

    const app = createApp({
      speechService,
      llmClient: {
        generateContent: vi.fn().mockRejectedValue(new Error('LLM down')),
      },
    });

    const res = await request(app)
      .post('/api/voice/turn')
      .field('callerId', 'voice-hazard')
      .attach('audio', Buffer.from('audio-bytes'), {
        filename: 'hazard.webm',
        contentType: 'audio/webm',
      });

    expect(res.status).toBe(200);
    expect(res.body.transcript).toBe('వైర్ లో స్పార్క్ వస్తుంది');
    expect(res.body.safety).toBe(true);
    expect(res.body.reply.startsWith(SAFETY_WARNING_TE)).toBe(true);
    expect(res.body.reply).toContain('ఎక్కడ');
    expect(res.body.audioBase64).toBe('UklGRg==');
    expect(res.body.audioMimeType).toBe('audio/wav');
  });

  it('returns 422 with readable message when transcript is empty', async () => {
    const speechService = {
      transcribeAudio: vi.fn().mockResolvedValueOnce({
        transcript: '   ',
        languageCode: 'te-IN',
      }),
      synthesizeSpeech: vi.fn(),
    };

    const app = createApp({ speechService });

    const res = await request(app)
      .post('/api/voice/turn')
      .field('callerId', 'voice-empty')
      .attach('audio', Buffer.from('silence'), {
        filename: 'empty.webm',
        contentType: 'audio/webm',
      });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/speech|hear/i);
    expect(speechService.synthesizeSpeech).not.toHaveBeenCalled();
  });

  it('reuses text turn logic to ask confirmation on matched landmark', async () => {
    const speechService = {
      transcribeAudio: vi.fn().mockResolvedValueOnce({
        transcript: 'గాజువాకలో కరెంట్ లేదు',
        languageCode: 'te-IN',
      }),
      synthesizeSpeech: vi.fn().mockResolvedValueOnce({
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
      }),
    };

    const llmClient = {
      generateContent: vi
        .fn()
        .mockResolvedValueOnce({
          functionCalls: [
            {
              name: 'createIncident',
              args: { type: 'power_outage', landmarkText: 'గాజువాక' },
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
                parts: [
                  {
                    text: 'Gajuwaka Junction — ఒకే ఇంటికా లేదా మొత్తం వీధికా?',
                  },
                ],
              },
            },
          ],
        }),
    };

    const app = createApp({ speechService, llmClient });

    const res = await request(app)
      .post('/api/voice/turn')
      .field('callerId', 'voice-ok')
      .attach('audio', Buffer.from('audio-bytes'), {
        filename: 'clip.wav',
        contentType: 'audio/wav',
      });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeNull();
    expect(res.body.reply).toContain('Gajuwaka Junction');
    expect(res.body.audioBase64).toBe('UklGRg==');
    expect(speechService.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ languageCode: 'te-IN' })
    );
  });

  it('uses English TTS language for Latin-script Tenglish replies', async () => {
    const speechService = {
      transcribeAudio: vi.fn().mockResolvedValueOnce({
        transcript: 'Gajuwaka lo current ledu',
        languageCode: 'te-IN',
      }),
      synthesizeSpeech: vi.fn().mockResolvedValueOnce({
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
      }),
    };
    const llmClient = {
      generateContent: vi
        .fn()
        .mockResolvedValueOnce({
          functionCalls: [
            {
              name: 'createIncident',
              args: { type: 'power_outage', landmarkText: 'Gajuwaka' },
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
                parts: [
                  {
                    text: 'Gajuwaka Junction — Oke intika leda motham veedhika?',
                  },
                ],
              },
            },
          ],
        }),
    };

    const app = createApp({ speechService, llmClient });
    const res = await request(app)
      .post('/api/voice/turn')
      .field('callerId', 'voice-tenglish')
      .attach('audio', Buffer.from('audio-bytes'), {
        filename: 'clip.wav',
        contentType: 'audio/wav',
      });

    expect(res.status).toBe(200);
    expect(res.body.reply).toContain('Gajuwaka Junction');
    expect(speechService.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ languageCode: 'en-IN' })
    );
  });
});
