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
import {
  DEPARTMENTS,
  DEPARTMENT_SOURCES,
  GENERAL_EMERGENCY,
  GVMC_CALL_CENTRE,
} from '../src/data/departments.js';
import { completeTicket, planTickets } from '../src/services/dispatch.js';
import { createOrMergeSituationIncident } from '../src/services/dedup.js';
import {
  effectiveSituation,
  isElectricalDanger,
  isLifeDanger,
  validateSituation,
} from '../src/services/situation.js';
import { SAFETY_ADVICE, URGENT_DANGER_WARNING } from '../src/services/triage.js';

let mongoServer;
let duvvada;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await seedLandmarks();
  duvvada = await Landmark.findOne({ name: 'Duvvada Railway Gate' });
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

function toolCall(type, landmarkText, situation, facts = []) {
  const args = {
    type,
    landmarkText,
    situation,
    ...(facts.length ? { facts } : {}),
  };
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

async function loadTickets(incidentId) {
  const tickets = await Ticket.find({ incidentId }).sort({ step: 1 });
  const byId = new Map(tickets.map((t) => [String(t._id), t]));
  const byKey = new Map(tickets.map((t) => [t.key, t]));
  const depKeys = (ticket) =>
    (ticket.dependsOn || [])
      .map((id) => byId.get(String(id))?.key)
      .filter(Boolean)
      .sort();
  return { tickets, byId, byKey, depKeys };
}

async function complete(app, ticketId) {
  return request(app).post(`/api/tickets/${ticketId}/done`);
}

describe('Stage 12: situation-aware triage and department dispatch', () => {
  it('12.3 exposes the department directory with helplines and recorded sources', async () => {
    const ids = DEPARTMENTS.map((d) => d.id);
    for (const id of [
      'energy',
      'water_supply',
      'drainage',
      'works',
      'sanitation',
      'water_resources',
      'fire',
      'medical',
      'police',
      'gas',
    ]) {
      expect(ids).toContain(id);
    }

    for (const dept of DEPARTMENTS) {
      expect(dept.name).toBeTruthy();
      expect(dept.handles).toBeTruthy();
      expect(dept.helpline).toBeTruthy();
      expect(dept.actions.length).toBeGreaterThan(0);
      expect(DEPARTMENT_SOURCES[dept.source]?.url).toMatch(/^https:/);
    }

    const byId = Object.fromEntries(DEPARTMENTS.map((d) => [d.id, d]));
    expect(GVMC_CALL_CENTRE).toBe('1800-4250-0009');
    expect(GENERAL_EMERGENCY).toBe('112');
    expect(byId.energy.helpline).toBe('1912');
    expect(byId.fire.helpline).toBe('101');
    expect(byId.medical.helpline).toBe('108');
    expect(byId.police.helpline).toBe('100');
    expect(byId.gas.helpline).toBe('1906');
    expect(byId.water_supply.helpline).toBe(GVMC_CALL_CENTRE);
    expect(DEPARTMENT_SOURCES.gvmc.verified).toBe(true);
    expect(DEPARTMENT_SOURCES.lpg1906.verified).toBe(true);

    const app = createApp({ adminKey: 'k' });
    const res = await request(app)
      .get('/api/departments')
      .set('x-admin-key', 'k');
    expect(res.status).toBe(200);
    expect(res.body.departments).toHaveLength(DEPARTMENTS.length);
  });

  it('12.1 validates the situation record and treats unknown electrical danger as yes', () => {
    expect(validateSituation({ liveWire: 'maybe' }).ok).toBe(false);
    expect(validateSituation({ liveWire: 'yes', flooding: 'no', notes: 'x' }).ok).toBe(
      true
    );

    const eff = effectiveSituation({
      liveWire: 'unknown',
      fallenPole: 'no',
      electricityNearWater: 'no',
      sparking: 'no',
    });
    expect(eff.liveWire).toBe('yes');
    expect(isElectricalDanger(eff)).toBe(true);
    expect(isLifeDanger({ gasLeak: 'yes' })).toBe(true);
    expect(
      isLifeDanger(
        sit({ powerOut: 'yes', electrical: undefined })
      )
    ).toBe(false);
  });

  it('12.4 burst pipe + flood + live wire creates the full dependency chain', async () => {
    const llmClient = createLlm(
      toolCall(
        'live_wire_water',
        'Duvvada',
        sit({
          liveWire: 'yes',
          electricityNearWater: 'yes',
          pipeBurst: 'yes',
          flooding: 'yes',
          notes: 'pipe burst, flood, live wire',
        })
      ),
      textReply('Duvvada Railway Gate — Evarikaina gayam ayyinda?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const res = await request(app).post('/api/turn').send({
      callerId: 's12-burst',
      text: 'Duvvada lo pipe burst, flood, live wire',
    });
    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeTruthy();
    expect(res.body.reply).toContain('Evarikaina gayam ayyinda?');

    const incident = await Incident.findById(res.body.incidentId);
    expect(incident.situation.liveWire).toBe('yes');
    expect(incident.situation.pipeBurst).toBe('yes');
    expect(incident.situation.flooding).toBe('yes');
    expect(incident.priority).toBe('critical');

    const { byKey, depKeys } = await loadTickets(incident._id);
    expect([...byKey.keys()]).toEqual([
      'cordon',
      'isolate',
      'shut_valve',
      'drain',
      'repair_lines',
      'restore_power',
    ]);
    expect(byKey.get('cordon')).toMatchObject({
      department: 'works',
      status: 'ready',
    });
    expect(byKey.get('isolate')).toMatchObject({
      department: 'energy',
      status: 'ready',
    });
    expect(byKey.get('shut_valve').department).toBe('water_supply');
    expect(byKey.get('shut_valve').status).toBe('locked');
    expect(depKeys(byKey.get('shut_valve'))).toEqual(['isolate']);
    expect(byKey.get('drain').department).toBe('drainage');
    expect(depKeys(byKey.get('drain'))).toEqual(['isolate', 'shut_valve']);
    expect(depKeys(byKey.get('repair_lines'))).toEqual(['drain', 'isolate']);
    expect(depKeys(byKey.get('restore_power'))).toEqual([
      'cordon',
      'drain',
      'isolate',
      'repair_lines',
      'shut_valve',
    ]);

    // Complete in dependency order.
    expect((await complete(app, byKey.get('cordon')._id)).status).toBe(200);
    expect((await complete(app, byKey.get('shut_valve')._id)).status).toBe(409);
    expect((await complete(app, byKey.get('isolate')._id)).status).toBe(200);

    let state = await loadTickets(incident._id);
    expect(state.byKey.get('shut_valve').status).toBe('ready');
    expect(state.byKey.get('drain').status).toBe('locked');

    expect((await complete(app, state.byKey.get('shut_valve')._id)).status).toBe(200);
    state = await loadTickets(incident._id);
    expect(state.byKey.get('drain').status).toBe('ready');
    expect((await complete(app, state.byKey.get('drain')._id)).status).toBe(200);

    state = await loadTickets(incident._id);
    expect(state.byKey.get('repair_lines').status).toBe('ready');
    expect((await complete(app, state.byKey.get('repair_lines')._id)).status).toBe(200);

    state = await loadTickets(incident._id);
    expect(state.byKey.get('restore_power').status).toBe('ready');
    const finalDone = await complete(app, state.byKey.get('restore_power')._id);
    expect(finalDone.status).toBe(200);
    expect(finalDone.body.incident.status).toBe('awaiting_verification');
  });

  it('12.4 tree on wires orders removal and repair after isolation', async () => {
    const llmClient = createLlm(
      toolCall(
        'fallen_tree',
        'Pendurthi',
        sit({
          fallenTree: 'yes',
          liveWire: 'yes',
          electricityNearWater: 'yes',
        })
      ),
      textReply('Pendurthi Railway Station — Daggarlo current wires unnatunnaya?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const res = await request(app).post('/api/turn').send({
      callerId: 's12-tree',
      text: 'Pendurthi lo chettu wires paina padindi',
    });
    expect(res.body.incidentId).toBeTruthy();

    const { byKey, depKeys } = await loadTickets(res.body.incidentId);
    expect([...byKey.keys()]).toEqual([
      'cordon',
      'isolate',
      'remove_tree',
      'repair_lines',
      'restore_power',
    ]);
    expect(byKey.get('remove_tree')).toMatchObject({
      department: 'works',
      status: 'locked',
    });
    expect(depKeys(byKey.get('remove_tree'))).toEqual(['isolate']);
    expect(depKeys(byKey.get('repair_lines'))).toEqual(['isolate', 'remove_tree']);
    expect(depKeys(byKey.get('restore_power'))).toEqual([
      'cordon',
      'isolate',
      'remove_tree',
      'repair_lines',
    ]);
  });

  it('12.4 power cut only creates only the restore-power ticket', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka', sit({ powerOut: 'yes' })),
      textReply('Gajuwaka Junction — Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?'),
      textReply('Problem: power outage at Gajuwaka Junction. Idi correct ena?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 's12-power',
      text: 'Gajuwaka lo current ledu',
    });
    expect(t1.body.incidentId).toBeNull();
    expect(t1.body.reply).toContain('Oke intika');

    await request(app).post('/api/turn').send({ callerId: 's12-power', text: 'motham street' });
    await request(app).post('/api/turn').send({ callerId: 's12-power', text: '1 hour' });
    await request(app).post('/api/turn').send({ callerId: 's12-power', text: 'ledu' });
    const confirm = await request(app).post('/api/turn').send({
      callerId: 's12-power',
      text: 'avunu',
    });

    expect(confirm.body.incidentId).toBeTruthy();
    expect(confirm.body.reply).toMatch(/mock ETA/i);
    expect(confirm.body.reply).toMatch(/report logged for/i);

    const incident = await Incident.findById(confirm.body.incidentId);
    expect(incident.priority).toBe('normal');
    expect(incident.situation.powerOut).toBe('yes');

    const { tickets, byKey, depKeys } = await loadTickets(incident._id);
    expect(tickets).toHaveLength(1);
    expect(byKey.get('restore_power')).toMatchObject({
      department: 'energy',
      status: 'ready',
    });
    expect(depKeys(byKey.get('restore_power'))).toEqual([]);
  });

  it('12.4 blocked drain only creates only the drainage ticket', async () => {
    const llmClient = createLlm(
      toolCall('blocked_drain', 'Sheela Nagar', sit({ blockedDrain: 'yes' })),
      textReply('Neeru illaloki vastonda?'),
      textReply('Manhole terichi unda?'),
      textReply('Idi current wire leda sthambham daggara unda?'),
      textReply('Problem: blocked drain. Idi correct ena?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    await request(app).post('/api/turn').send({
      callerId: 's12-drain',
      text: 'Sheela Nagar lo drain block avutundi',
    });
    await request(app).post('/api/turn').send({ callerId: 's12-drain', text: 'ledu' });
    await request(app).post('/api/turn').send({ callerId: 's12-drain', text: 'ledu' });
    await request(app).post('/api/turn').send({ callerId: 's12-drain', text: 'ledu' });
    const confirm = await request(app).post('/api/turn').send({
      callerId: 's12-drain',
      text: 'avunu',
    });

    expect(confirm.body.incidentId).toBeTruthy();
    const { tickets, byKey } = await loadTickets(confirm.body.incidentId);
    expect(tickets).toHaveLength(1);
    expect(byKey.get('drain')).toMatchObject({
      department: 'drainage',
      status: 'ready',
    });
  });

  it('12.4 gas leak creates gas and cordon tickets immediately with helpline advice first', async () => {
    const llmClient = createLlm(
      toolCall('gas_leak', 'MVP Colony', sit({ gasLeak: 'yes' })),
      textReply('MVP Colony — Evarikaina gayam ayyinda?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const res = await request(app).post('/api/turn').send({
      callerId: 's12-gas',
      text: 'MVP Colony lo gas leak',
    });

    expect(res.status).toBe(200);
    expect(res.body.incidentId).toBeTruthy();
    expect(res.body.reply.startsWith(SAFETY_ADVICE.gas_leak.tenglish)).toBe(true);
    expect(res.body.reply).toContain('1906');

    const incident = await Incident.findById(res.body.incidentId);
    expect(incident.priority).toBe('critical');

    const { byKey } = await loadTickets(incident._id);
    expect([...byKey.keys()].sort()).toEqual(['cordon', 'gas']);
    expect(byKey.get('cordon').department).toBe('works');
    expect(byKey.get('gas').department).toBe('gas');
    expect(byKey.get('gas').status).toBe('ready');
  });

  it('12.2 a danger first mentioned on turn 3 creates the incident, warns again and raises priority', async () => {
    const llmClient = createLlm(
      toolCall('power_outage', 'Gajuwaka', sit({ powerOut: 'yes' })),
      textReply('Gajuwaka Junction — Oke intika leda motham veedhika?'),
      textReply('Eppati nundi current ledu?'),
      textReply('Spark leda kaalina vaasana unda?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const t1 = await request(app).post('/api/turn').send({
      callerId: 's12-turn3',
      text: 'Gajuwaka lo current ledu',
    });
    expect(t1.body.incidentId).toBeNull();

    await request(app).post('/api/turn').send({
      callerId: 's12-turn3',
      text: 'motham street',
    });
    expect(await Incident.countDocuments()).toBe(0);

    const t3 = await request(app).post('/api/turn').send({
      callerId: 's12-turn3',
      text: 'spark avutundi',
    });

    expect(t3.status).toBe(200);
    expect(t3.body.incidentId).toBeTruthy();
    expect(t3.body.reply.startsWith(URGENT_DANGER_WARNING.tenglish)).toBe(true);

    const incident = await Incident.findById(t3.body.incidentId);
    expect(incident.priority).toBe('critical');
    expect(incident.situation.sparking).toBe('yes');

    const { byKey, depKeys } = await loadTickets(incident._id);
    expect(byKey.get('isolate')).toMatchObject({
      department: 'energy',
      status: 'ready',
    });
    expect(byKey.get('repair_lines').status).toBe('locked');
    expect(depKeys(byKey.get('repair_lines'))).toEqual(['isolate']);
  });

  it('12.2 handles a vague opening without creating an incident, then continues triage', async () => {
    const llmClient = createLlm(
      textReply('Meeru ae area lo entha problem undi? Konchem cheppandi.'),
      toolCall('power_outage', 'Gajuwaka', sit({ powerOut: 'yes' })),
      textReply('Gajuwaka Junction — Oke intika leda motham veedhika?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const vague = await request(app).post('/api/turn').send({
      callerId: 's12-vague',
      text: 'maa street lo problem undi',
    });
    expect(vague.status).toBe(200);
    expect(vague.body.incidentId).toBeNull();
    expect(vague.body.reply).toContain('ae area');
    expect(await Incident.countDocuments()).toBe(0);

    const next = await request(app).post('/api/turn').send({
      callerId: 's12-vague',
      text: 'Gajuwaka lo current ledu',
    });
    expect(next.status).toBe(200);
    expect(next.body.incidentId).toBeNull();
    expect(next.body.reply).toContain('Oke intika');

    const session = await Session.findOne({ callerId: 's12-vague' });
    expect(session.triage.type).toBe('power_outage');
  });

  it('12.5 merging a new hazard adds tickets without losing completed work', async () => {
    const llmClient = createLlm(
      toolCall(
        'live_wire_water',
        'Duvvada',
        sit({ liveWire: 'yes', electricityNearWater: 'yes' })
      ),
      textReply('Duvvada Railway Gate — Evarikaina gayam ayyinda?'),
      toolCall(
        'flooding',
        'Duvvada',
        sit({ liveWire: 'yes', flooding: 'yes', blockedDrain: 'yes' })
      ),
      textReply('Duvvada Railway Gate — Neeti daggara current wires unnatunnaya?')
    );
    const app = createApp({ llmClient, geocoder: noGeocode });

    const first = await request(app).post('/api/turn').send({
      callerId: 's12-merge1',
      text: 'Duvvada lo live wire',
    });
    const incidentId = first.body.incidentId;
    expect(incidentId).toBeTruthy();

    let state = await loadTickets(incidentId);
    const cordonDone = await complete(app, state.byKey.get('cordon')._id);
    expect(cordonDone.status).toBe(200);

    const second = await request(app).post('/api/turn').send({
      callerId: 's12-merge2',
      text: 'Duvvada lo flood mariyu live wire',
    });
    expect(second.body.incidentId).toBe(incidentId);

    const incident = await Incident.findById(incidentId);
    expect(incident.households).toBe(2);
    expect(incident.situation.flooding).toBe('yes');

    state = await loadTickets(incidentId);
    expect(state.byKey.get('cordon').status).toBe('done');
    expect(state.byKey.get('drain')).toBeTruthy();
    expect(state.byKey.get('drain').status).toBe('locked');
    expect(state.depKeys(state.byKey.get('drain'))).toEqual(['isolate']);
    expect(state.depKeys(state.byKey.get('repair_lines'))).toEqual([
      'drain',
      'isolate',
    ]);
  });

  it('12.4 a new electrical danger relocks unfinished work that needs isolation', async () => {
    const first = await createOrMergeSituationIncident({
      type: 'flooding',
      landmark: duvvada,
      callerId: 's12-relock-1',
      situation: sit({ flooding: 'yes' }),
    });
    const incidentId = first.incident._id;
    let state = await loadTickets(incidentId);
    expect(state.byKey.get('cordon').status).toBe('ready');
    expect(state.byKey.get('drain').status).toBe('ready');

    await completeTicket(state.byKey.get('cordon')._id.toString());

    const second = await createOrMergeSituationIncident({
      type: 'flooding',
      landmark: duvvada,
      callerId: 's12-relock-2',
      situation: sit({ flooding: 'yes', liveWire: 'yes' }),
    });
    expect(second.merged).toBe(true);
    expect(second.incident._id.toString()).toBe(incidentId.toString());

    state = await loadTickets(incidentId);
    expect(state.byKey.get('cordon').status).toBe('done');
    expect(state.byKey.get('isolate')).toBeTruthy();
    expect(state.byKey.get('isolate').status).toBe('ready');
    expect(state.byKey.get('drain').status).toBe('locked');
    expect(state.depKeys(state.byKey.get('drain'))).toEqual(['isolate']);
  });
});
