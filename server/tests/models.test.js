import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Landmark } from '../src/models/Landmark.js';
import { Incident } from '../src/models/Incident.js';
import { Ticket } from '../src/models/Ticket.js';
import { Session } from '../src/models/Session.js';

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

describe('Mongoose models', () => {
  it('saves a Landmark with aliases and zone IDs', async () => {
    const landmark = await Landmark.create({
      name: 'Gajuwaka Junction',
      aliases: ['gajuwaka', 'gajuwaka centre'],
      feederId: 'FDR-MOCK-01',
      ward: 'WARD-MOCK-12',
      waterZone: 'WZ-MOCK-03',
    });

    expect(landmark.name).toBe('Gajuwaka Junction');
    expect(landmark.aliases).toEqual(['gajuwaka', 'gajuwaka centre']);
  });

  it('validates Incident enums and applies defaults', async () => {
    const incident = await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka',
      reporters: ['caller-1'],
    });

    expect(incident.priority).toBe('normal');
    expect(incident.status).toBe('open');
    expect(incident.households).toBe(1);
    expect(incident.createdAt).toBeInstanceOf(Date);

    await expect(
      Incident.create({ type: 'invalid_type', reporters: ['caller-1'] })
    ).rejects.toThrow();
  });

  it('saves a Ticket linked to an Incident', async () => {
    const incident = await Incident.create({
      type: 'live_wire_water',
      reporters: ['caller-1'],
    });

    const ticket = await Ticket.create({
      incidentId: incident._id,
      department: 'energy',
      step: 1,
      action: 'Isolate feeder',
      dependsOn: null,
      status: 'ready',
    });

    expect(ticket.department).toBe('energy');
    expect(ticket.status).toBe('ready');
    expect(ticket.dependsOn).toBeNull();
  });

  it('saves a Session with unique callerId and messages', async () => {
    const session = await Session.create({
      callerId: 'caller-1',
      messages: [{ role: 'user', text: 'Gajuwaka lo current ledu' }],
    });

    expect(session.safetyWarned).toBe(false);
    expect(session.incidentId).toBeNull();
    expect(session.messages).toHaveLength(1);
  });
});
