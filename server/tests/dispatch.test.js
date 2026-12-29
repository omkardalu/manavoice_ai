import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Ticket } from '../src/models/Ticket.js';
import {
  TICKET_TEMPLATES,
  createTicketsForIncident,
} from '../src/services/dispatch.js';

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

describe('dispatch service and POST /api/tickets/:id/done', () => {
  it('defines 3-step parent-child template for live_wire_water and 1-step for others', () => {
    expect(TICKET_TEMPLATES.live_wire_water).toHaveLength(3);
    expect(TICKET_TEMPLATES.live_wire_water.map((t) => t.department)).toEqual([
      'energy',
      'water',
      'energy',
    ]);
    expect(TICKET_TEMPLATES.power_outage).toHaveLength(1);
    expect(TICKET_TEMPLATES.water_leak).toHaveLength(1);
    expect(TICKET_TEMPLATES.blocked_drain).toHaveLength(1);
    expect(TICKET_TEMPLATES.fallen_pole).toHaveLength(1);
  });

  it('creates chained tickets with only step 1 ready and is idempotent', async () => {
    const incident = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Duvvada Railway Gate',
      reporters: ['c1'],
      priority: 'critical',
    });

    const first = await createTicketsForIncident(incident);
    expect(first).toHaveLength(3);
    expect(first[0].status).toBe('ready');
    expect(first[0].dependsOn).toBeNull();
    expect(first[1].status).toBe('locked');
    expect(first[1].dependsOn.toString()).toBe(first[0]._id.toString());
    expect(first[2].status).toBe('locked');
    expect(first[2].dependsOn.toString()).toBe(first[1]._id.toString());

    const second = await createTicketsForIncident(incident);
    expect(second).toHaveLength(3);
    expect(await Ticket.countDocuments({ incidentId: incident._id })).toBe(3);
  });

  it('rejects completing a locked ticket and unlocks sequence until awaiting_verification', async () => {
    const app = createApp();
    const incident = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Auto Nagar Signal',
      reporters: ['c1'],
      priority: 'critical',
      status: 'open',
    });

    const [t1, t2, t3] = await createTicketsForIncident(incident);

    // Locked tickets must be rejected
    const lockedRes = await request(app).post(`/api/tickets/${t2._id}/done`);
    expect(lockedRes.status).toBe(409);
    expect(lockedRes.body.error).toMatch(/locked/i);

    const lockedRes3 = await request(app).post(`/api/tickets/${t3._id}/done`);
    expect(lockedRes3.status).toBe(409);

    // Complete step 1 -> unlocks step 2
    const done1 = await request(app).post(`/api/tickets/${t1._id}/done`);
    expect(done1.status).toBe(200);
    expect(done1.body.ticket.status).toBe('done');
    expect(done1.body.unlockedTicket._id).toBe(t2._id.toString());
    expect(done1.body.unlockedTicket.status).toBe('ready');
    expect(done1.body.incident.status).toBe('open');

    // Step 3 is still locked until step 2 is done
    const stillLocked3 = await request(app).post(`/api/tickets/${t3._id}/done`);
    expect(stillLocked3.status).toBe(409);

    // Complete step 2 -> unlocks step 3
    const done2 = await request(app).post(`/api/tickets/${t2._id}/done`);
    expect(done2.status).toBe(200);
    expect(done2.body.unlockedTicket._id).toBe(t3._id.toString());
    expect(done2.body.unlockedTicket.status).toBe('ready');
    expect(done2.body.incident.status).toBe('open');

    // Complete step 3 -> incident becomes awaiting_verification
    const done3 = await request(app).post(`/api/tickets/${t3._id}/done`);
    expect(done3.status).toBe(200);
    expect(done3.body.unlockedTicket).toBeNull();
    expect(done3.body.incident.status).toBe('awaiting_verification');

    const refreshed = await Incident.findById(incident._id);
    expect(refreshed.status).toBe('awaiting_verification');
  });

  it('single-department incident transitions to awaiting_verification after one ticket', async () => {
    const app = createApp();
    const incident = await Incident.create({
      type: 'blocked_drain',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['c1'],
    });

    const [t1] = await createTicketsForIncident(incident);
    expect(t1.department).toBe('municipal');
    expect(t1.status).toBe('ready');

    const res = await request(app).post(`/api/tickets/${t1._id}/done`);
    expect(res.status).toBe(200);
    expect(res.body.incident.status).toBe('awaiting_verification');
  });
});
