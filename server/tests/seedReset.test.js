import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Incident } from '../src/models/Incident.js';
import { Landmark } from '../src/models/Landmark.js';
import { Session } from '../src/models/Session.js';
import { Ticket } from '../src/models/Ticket.js';
import { LANDMARKS, resetDemoData } from '../src/seed.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([
    Landmark.deleteMany({}),
    Incident.deleteMany({}),
    Ticket.deleteMany({}),
    Session.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('seed:reset', () => {
  it('refuses to reset unless confirm is true', async () => {
    await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['keep-me'],
    });

    await expect(resetDemoData({ confirm: false })).rejects.toThrow(/--confirm/);
    expect(await Incident.countDocuments()).toBe(1);
  });

  it('clears previous records and restores demo landmarks and sample incidents when confirmed', async () => {
    await Incident.create({
      type: 'power_outage',
      landmarkText: 'Old Incident',
      reporters: ['old-caller'],
    });
    await Session.create({
      callerId: 'old-session',
      messages: [{ role: 'user', text: 'hi' }],
    });

    const summary = await resetDemoData({ confirm: true });

    expect(summary.landmarks).toBe(LANDMARKS.length);
    expect(summary.incidents).toBeGreaterThanOrEqual(2);
    expect(await Session.countDocuments()).toBe(0);
    expect(await Landmark.countDocuments()).toBe(LANDMARKS.length);
    expect(await Incident.findOne({ landmarkText: 'Old Incident' })).toBeNull();
    expect(await Ticket.countDocuments()).toBeGreaterThanOrEqual(summary.incidents);
  });
});
