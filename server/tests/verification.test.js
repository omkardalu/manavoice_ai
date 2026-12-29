import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/Incident.js';
import { Ticket } from '../src/models/Ticket.js';
import { createTicketsForIncident, completeTicket } from '../src/services/dispatch.js';
import {
  classifyVerificationAnswer,
  raisePriorityOneLevel,
} from '../src/services/verification.js';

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

describe('verification service and POST /api/incidents/:id/verify', () => {
  it('classifies yes, no, and unclear/silence answers accurately', () => {
    expect(classifyVerificationAnswer('Ledu, inka raledu')).toBe('no');
    expect(classifyVerificationAnswer('No, still no power')).toBe('no');
    expect(classifyVerificationAnswer('లేదు ఇంకా రాలేదు')).toBe('no');
    expect(classifyVerificationAnswer('avunu kaadu')).toBe('no');

    expect(classifyVerificationAnswer('Yes, it is fixed')).toBe('yes');
    expect(classifyVerificationAnswer('avunu current vachindi')).toBe('yes');
    expect(classifyVerificationAnswer('అవును వచ్చింది')).toBe('yes');

    expect(classifyVerificationAnswer('')).toBe('unclear');
    expect(classifyVerificationAnswer('   ')).toBe('unclear');
    expect(classifyVerificationAnswer(null)).toBe('unclear');
    expect(classifyVerificationAnswer('maybe later')).toBe('unclear');
    expect(classifyVerificationAnswer('telidu')).toBe('unclear');

    // Contractions, mixed-language and negation variants
    expect(classifyVerificationAnswer("No, they didn't come yet")).toBe('no');
    expect(classifyVerificationAnswer('Fixed nahi hua')).toBe('no');
    expect(classifyVerificationAnswer('Abhi tak nahi aaya')).toBe('no');
    expect(classifyVerificationAnswer('Not working still')).toBe('no');
    expect(classifyVerificationAnswer('Haan, ab aa gaya')).toBe('yes');
    expect(classifyVerificationAnswer('పని అయిపోయింది, ధన్యవాదాలు')).toBe('yes');
  });

  it('raises priority by one level and caps at critical', () => {
    expect(raisePriorityOneLevel('normal')).toBe('high');
    expect(raisePriorityOneLevel('high')).toBe('critical');
    expect(raisePriorityOneLevel('critical')).toBe('critical');
  });

  it('"Ledu, inka raledu" reopens incident, raises priority, and resets tickets', async () => {
    const onIncidentUpdated = vi.fn();
    const app = createApp({ onIncidentUpdated });

    const incident = await Incident.create({
      type: 'live_wire_water',
      landmarkText: 'Duvvada Railway Gate',
      reporters: ['c1', 'c2'],
      households: 2,
      priority: 'normal',
      status: 'awaiting_verification',
      etaMinutes: 90,
    });
    const tickets = await createTicketsForIncident(incident);
    await Ticket.updateMany({ incidentId: incident._id }, { $set: { status: 'done' } });

    const res = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: 'Ledu, inka raledu' });

    expect(res.status).toBe(200);
    expect(res.body.verdict).toBe('no');
    expect(res.body.incident.status).toBe('reopened');
    expect(res.body.incident.priority).toBe('high');
    expect(res.body.incident.etaMinutes).toBe(45);

    const updatedTickets = await Ticket.find({ incidentId: incident._id }).sort({ step: 1 });
    expect(updatedTickets).toHaveLength(4);
    expect(updatedTickets[0].status).toBe('ready');
    expect(updatedTickets[1].status).toBe('ready');
    expect(updatedTickets[2].status).toBe('locked');
    expect(updatedTickets[3].status).toBe('locked');
    expect(Array.isArray(updatedTickets[2].dependsOn)).toBe(true);
    expect(onIncidentUpdated).toHaveBeenCalledTimes(1);
  });

  it('silence or unclear answer never verifies and keeps awaiting_verification', async () => {
    const app = createApp();

    const incident = await Incident.create({
      type: 'power_outage',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['c1'],
      priority: 'normal',
      status: 'awaiting_verification',
    });

    const silence = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: '' });
    expect(silence.status).toBe(200);
    expect(silence.body.verdict).toBe('unclear');
    expect(silence.body.incident.status).toBe('awaiting_verification');

    const unclear = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: 'check chestunna' });
    expect(unclear.status).toBe(200);
    expect(unclear.body.verdict).toBe('unclear');
    expect(unclear.body.incident.status).toBe('awaiting_verification');
  });

  it('verifies only when every reporter answers yes, and reopens if any caller says no', async () => {
    const app = createApp();

    const incident = await Incident.create({
      type: 'power_outage',
      landmarkText: 'MVP Colony Sector 4',
      reporters: ['c1', 'c2'],
      priority: 'high',
      status: 'awaiting_verification',
    });
    await createTicketsForIncident(incident);
    await Ticket.updateMany({ incidentId: incident._id }, { $set: { status: 'done' } });

    // One yes is not enough while another reporter has not answered.
    const yesRes = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: 'Avunu, current vachindi' });
    expect(yesRes.status).toBe(200);
    expect(yesRes.body.verdict).toBe('yes');
    expect(yesRes.body.incident.status).toBe('awaiting_verification');

    // Second reporter says no -> reopen and raise priority.
    const noRes = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c2', answer: 'No, power still off' });
    expect(noRes.status).toBe(200);
    expect(noRes.body.verdict).toBe('no');
    expect(noRes.body.incident.status).toBe('reopened');
    expect(noRes.body.incident.priority).toBe('critical');
    expect(noRes.body.incident.etaMinutes).toBe(20);

    // Complete the reset tickets again, then both reporters confirm -> verified.
    const resetTickets = await Ticket.find({ incidentId: incident._id }).sort({ step: 1 });
    await completeTicket(resetTickets[0]._id.toString());

    const c1Again = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c1', answer: 'avunu vachindi' });
    expect(c1Again.body.incident.status).toBe('awaiting_verification');

    const c2Again = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'c2', answer: 'Yes, fixed' });
    expect(c2Again.status).toBe(200);
    expect(c2Again.body.incident.status).toBe('verified');
    expect(c2Again.body.incident.activeKey).toBeNull();
  });

  it('rejects verification from a caller who did not report the incident', async () => {
    const app = createApp();
    const incident = await Incident.create({
      type: 'water_leak',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['reporter-1'],
      status: 'awaiting_verification',
    });

    const res = await request(app)
      .post(`/api/incidents/${incident._id}/verify`)
      .send({ callerId: 'random-stranger', answer: 'Yes, fixed' });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/reporter/i);
    const unchanged = await Incident.findById(incident._id);
    expect(unchanged.status).toBe('awaiting_verification');
    expect(unchanged.verifications).toHaveLength(0);
  });

  it('keeps verification history when tickets finish again after a reopen', async () => {
    const incident = await Incident.create({
      type: 'blocked_drain',
      landmarkText: 'Gajuwaka Junction',
      reporters: ['c1'],
      priority: 'normal',
      status: 'reopened',
      verifications: [
        { callerId: 'c1', answer: 'Ledu, inka raledu', verdict: 'no' },
      ],
    });
    const [ticket] = await createTicketsForIncident(incident);

    const result = await completeTicket(ticket._id.toString());

    expect(result.ok).toBe(true);
    expect(result.incident.status).toBe('awaiting_verification');
    expect(result.incident.verifications).toHaveLength(1);
    expect(result.incident.verifications[0].verdict).toBe('no');
  });
});
