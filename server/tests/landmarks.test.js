import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Landmark } from '../src/models/Landmark.js';
import { LANDMARKS, seedLandmarks } from '../src/seed.js';
import { normalizeText, resolveLandmark } from '../src/services/landmarks.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await Landmark.deleteMany({});
  await seedLandmarks();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('seedLandmarks', () => {
  it('seeds a broad Visakhapatnam landmark list with clearly mock IDs and is idempotent', async () => {
    expect(LANDMARKS.length).toBeGreaterThanOrEqual(40);

    const names = LANDMARKS.map((l) => l.name);
    expect(new Set(names).size).toBe(names.length);
    const feederIds = LANDMARKS.map((l) => l.feederId);
    expect(new Set(feederIds).size).toBe(feederIds.length);

    const count1 = await Landmark.countDocuments();
    expect(count1).toBe(LANDMARKS.length);

    await seedLandmarks();
    const count2 = await Landmark.countDocuments();
    expect(count2).toBe(LANDMARKS.length);

    const sample = await Landmark.findOne({ name: 'Duvvada Railway Gate' });
    expect(sample).not.toBeNull();
    expect(sample.feederId).toMatch(/^MOCK-/);
    expect(sample.ward).toMatch(/^MOCK-/);
    expect(sample.waterZone).toMatch(/^MOCK-/);
  });
});

describe('landmarks service', () => {
  it('normalizes punctuation, casing, whitespace, and filler words', () => {
    expect(normalizeText('  Duvvada, Railway Gate pakkana!! ')).toBe(
      'duvvada railway gate'
    );
    expect(normalizeText('Auto Nagar signal daggara')).toBe(
      'auto nagar signal'
    );
  });

  it('uniquely matches "Duvvada railway gate pakkana" and fills all three IDs', async () => {
    const result = await resolveLandmark('Duvvada railway gate pakkana');
    expect(result.status).toBe('matched');
    expect(result.landmark.name).toBe('Duvvada Railway Gate');
    expect(result.landmark.feederId).toMatch(/^MOCK-/);
    expect(result.landmark.ward).toMatch(/^MOCK-/);
    expect(result.landmark.waterZone).toMatch(/^MOCK-/);
  });

  it('matches aliases including Telugu text', async () => {
    const en = await resolveLandmark('autonagar signal');
    expect(en.status).toBe('matched');
    expect(en.landmark.name).toBe('Auto Nagar Signal');

    const te = await resolveLandmark('గాజువాక జంక్షన్ దగ్గర');
    expect(te.status).toBe('matched');
    expect(te.landmark.name).toBe('Gajuwaka Junction');
  });

  it('returns ambiguous when multiple landmarks match instead of guessing', async () => {
    const result = await resolveLandmark('junction');
    expect(result.status).toBe('ambiguous');
    expect(result.matches.length).toBeGreaterThanOrEqual(2);
  });

  it('returns none for an unknown landmark', async () => {
    const result = await resolveLandmark('Atlantis Underwater Mall');
    expect(result.status).toBe('none');
    expect(result.matches).toEqual([]);
  });

  it('matches place names with attached Tenglish and Telugu case suffixes', async () => {
    const cases = [
      ['Gajuwakalo current ledu', 'Gajuwaka Junction'],
      ['గాజువాకలో కరెంట్ లేదు', 'Gajuwaka Junction'],
      ['Duvvadalo current ledu', 'Duvvada Railway Gate'],
      ['maddilapalelo water leak', 'Maddilapalem Bus Stand'],
      ['Pendurthiki current ledu', 'Pendurthi Railway Station'],
      ['MVP colony lo water leak', 'MVP Colony Sector 4'],
      ['గాజువాకలోని కరెంట్ సమస్య', 'Gajuwaka Junction'],
    ];

    for (const [phrase, expected] of cases) {
      const result = await resolveLandmark(phrase);
      expect(result.status, phrase).toBe('matched');
      expect(result.landmark.name, phrase).toBe(expected);
    }
  });

  it('matches small spelling variations without guessing between close places', async () => {
    const gaju = await resolveLandmark('Gajuvaka lo current ledu');
    expect(gaju.status).toBe('matched');
    expect(gaju.landmark.name).toBe('Gajuwaka Junction');

    const duvvada = await resolveLandmark('Duvada railway gate pakkana');
    expect(duvvada.status).toBe('matched');
    expect(duvvada.landmark.name).toBe('Duvvada Railway Gate');

    const stillUnknown = await resolveLandmark('Atlantis Underwater Mall');
    expect(stillUnknown.status).toBe('none');
  });

  it('recognizes the expanded Visakhapatnam localities', async () => {
    const cases = [
      ['Akkayyapalem lo current ledu', 'Akkayyapalem'],
      ['Madhurawada lo water leak', 'Madhurawada'],
      ['Malkapuram lo current ledu', 'Malkapuram'],
      ['Simhachalam lo current ledu', 'Simhachalam'],
      ['Seethammadhara lo current ledu', 'Seethammadhara'],
      ['Kancharapalem lo current ledu', 'Kancharapalem'],
      ['Dabagardens lo current ledu', 'Dabagardens'],
      ['Gopalapatnam lo current ledu', 'Gopalapatnam'],
      ['భీమిలిలో కరెంట్ లేదు', 'Bheemili'],
      ['Rushikonda lo water leak', 'Rushikonda'],
      ['Old Gajuwaka lo current ledu', 'Gajuwaka Junction'],
      ['New Gajuwaka lo current ledu', 'New Gajuwaka'],
    ];

    for (const [phrase, expected] of cases) {
      const result = await resolveLandmark(phrase);
      expect(result.status, phrase).toBe('matched');
      expect(result.landmark.name, phrase).toBe(expected);
    }
  });
});
