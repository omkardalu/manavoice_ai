import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Ticket } from '../src/models/Ticket.js';
import {
  completeTicket,
  createTicketsForIncident,
  planTickets,
} from '../src/services/dispatch.js';
import { deriveSituationFromLegacy } from '../src/services/situation.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([Incident.deleteMany({}), Ticket.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('dispatch planner and POST /api/tickets/:id/done', () => {
  it('plans dependency-ordered tickets by department from the situation record', () => {
    const liveWire = planTickets(deriveSituationFromLegacy('live_wire_water'));
    expect(liveWire.map((t) => t.key)).toEqual([
      'cordon',
      'isolate',
      'repair_lines',
      'restore_power',
    ]);
    expect(liveWire[0]).toMatchObject({ department: 'works', dependsOn: [] });
    expect(liveWire[1]).toMatchObject({ department: 'energy', dependsOn: [] });
    expect(liveWire[2].dependsOn).toEqual(['isolate']);
    expect(liveWire[3].dependsOn).toEqual([
      'cordon',
      'isolate',
      'repair_lines',
    ]);

    const drain = planTickets(deriveSituationFromLegacy('blocked_drain'));
    expect(drain).toHaveLength(1);
    expect(drain[0]).toMatchObject({
      key: 'drain',
      department: 'drainage',
      dependsOn: [],
    });
  });

  it('creates tickets idempotently with only ready steps unlocked', async () => {
    const incident = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Duvvada Railway Gate',
      reporters: ['c1'],
      priority: 'critical',
    });

    const first = await createTicketsForIncident(incident);
    expect(first).toHaveLength(4);
    expect(first.map((t) => t.status)).toEqual([
      'ready',
      'ready',
      'locked',
      'locked',
    ]);
    expect(Array.isArray(first[2].dependsOn)).toBe(true);

    const second = await createTicketsForIncident(incident);
    expect(second).toHaveLength(4);
    expect(await Ticket.countDocuments({ incidentId: incident._id })).toBe(4);
  });

  it('rejects locked tickets and unlocks only when all dependencies are done', async () => {
    const app = createApp();
    const incident = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Auto Nagar Signal',
      reporters: ['c1'],
      priority: 'critical',
      status: 'open',
    });

    const [cordon, isolate, repair, restore] =
      await createTicketsForIncident(incident);

    const lockedRes = await request(app).post(`/api/tickets/${repair._id}/done`);
    expect(lockedRes.status).toBe(409);
    expect(lockedRes.body.error).toMatch(/locked/i);

    const lockedRestore = await request(app).post(
      `/api/tickets/${restore._id}/done`
    );
    expect(lockedRestore.status).toBe(409);

    const doneCordon = await request(app).post(`/api/tickets/${cordon._id}/done`);
    expect(doneCordon.status).toBe(200);
    expect(doneCordon.body.incident.status).toBe('open');

    const doneIsolate = await request(app).post(`/api/tickets/${isolate._id}/done`);
    expect(doneIsolate.status).toBe(200);
    expect(
      doneIsolate.body.unlockedTickets.some((t) => t._id === repair._id.toString())
    ).toBe(true);

    const doneRepair = await request(app).post(`/api/tickets/${repair._id}/done`);
    expect(doneRepair.status).toBe(200);
    expect(
      doneRepair.body.unlockedTickets.some((t) => t._id === restore._id.toString())
    ).toBe(true);
    expect(doneRepair.body.incident.status).toBe('open');

    const doneRestore = await request(app).post(`/api/tickets/${restore._id}/done`);
    expect(doneRestore.status).toBe(200);
    expect(doneRestore.body.incident.status).toBe('awaiting_verification');

    const refreshed = await Incident.findById(incident._id);
    expect(refreshed.status).toBe('awaiting_verification');
  });

  it('single-ticket incident transitions to awaiting_verification after one ticket', async () => {
    const app = createApp();
    const incident = await Incident.create({
      type: 'blocked_drain',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['c1'],
    });

    const [t1] = await createTicketsForIncident(incident);
    expect(t1.department).toBe('drainage');
    expect(t1.status).toBe('ready');

    const res = await request(app).post(`/api/tickets/${t1._id}/done`);
    expect(res.status).toBe(200);
    expect(res.body.incident.status).toBe('awaiting_verification');

    const result = await completeTicket(t1._id.toString());
    expect(result.ok).toBe(false);
  });
});
