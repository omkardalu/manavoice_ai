import mongoose from 'mongoose';
import { Incident } from '../models/Incident.js';
import { Ticket } from '../models/Ticket.js';
import {
  deriveSituationFromLegacy,
  effectiveSituation,
  isElectricalDanger,
} from './situation.js';

const NEVER_LOCKED_DEPARTMENTS = new Set(['medical', 'fire', 'gas', 'police']);

// Code decides the tickets and their dependency order from the situation
// record. Gemini never chooses departments or dependencies.
export function planTickets(situation = {}) {
  const eff = effectiveSituation(situation);
  const electricalDanger = isElectricalDanger(eff);
  const defs = [];

  const add = (key, department, action, dependsOn = []) => {
    defs.push({ key, department, action, dependsOn });
  };

  const needsCordon = [
    'liveWire',
    'fallenPole',
    'fallenTree',
    'electricityNearWater',
    'sparking',
    'flooding',
    'gasLeak',
    'fire',
    'canalBreach',
    'roadDamage',
  ].some((field) => eff[field] === 'yes');

  const pipeBurst = eff.pipeBurst === 'yes';
  const fallenTree = eff.fallenTree === 'yes';
  const flooding = eff.flooding === 'yes';
  const blockedDrain = eff.blockedDrain === 'yes';
  const fallenPole = eff.fallenPole === 'yes';
  const liveWire = eff.liveWire === 'yes';
  const sparking = eff.sparking === 'yes';
  const powerOut = eff.powerOut === 'yes';
  const canalBreach = eff.canalBreach === 'yes';
  const roadDamage = eff.roadDamage === 'yes';
  const garbage = eff.garbage === 'yes';
  const deadAnimal = eff.deadAnimal === 'yes';

  if (needsCordon) {
    add('cordon', 'works', 'Cordon the area');
  }
  if (electricalDanger) {
    add('isolate', 'energy', 'Isolate power');
  }
  if (eff.fire === 'yes') {
    add('fire', 'fire', 'Fire and rescue response');
  }
  if (eff.injured === 'yes' || eff.trapped === 'yes') {
    add('medical', 'medical', 'Medical assistance for injuries');
  }
  if (eff.trapped === 'yes') {
    add('police', 'police', 'Traffic and crowd control');
  }
  if (eff.gasLeak === 'yes') {
    add('gas', 'gas', 'LPG leak response');
  }

  if (pipeBurst) {
    add(
      'shut_valve',
      'water_supply',
      'Shut valve and repair burst pipe',
      eff.electricityNearWater === 'yes' ? ['isolate'] : []
    );
  }

  if (fallenTree) {
    add(
      'remove_tree',
      'works',
      'Remove fallen tree',
      electricalDanger ? ['isolate'] : []
    );
  }

  if (flooding || blockedDrain) {
    const drainDeps = [];
    if (electricalDanger) drainDeps.push('isolate');
    if (pipeBurst) drainDeps.push('shut_valve');
    add(
      'drain',
      'drainage',
      flooding
        ? 'Enter, monitor and drain flooded area'
        : 'Clear blocked drain and drain water',
      drainDeps
    );
  }

  if (fallenPole || liveWire || sparking) {
    const repairDeps = [];
    if (electricalDanger) repairDeps.push('isolate');
    if (flooding || blockedDrain) repairDeps.push('drain');
    if (fallenTree) repairDeps.push('remove_tree');
    add('repair_lines', 'energy', 'Repair pole or lines', repairDeps);
  }

  if (canalBreach) {
    add('canal', 'water_resources', 'Inspect canal or bund breach');
  }
  if (roadDamage) {
    add('road', 'works', 'Repair road damage');
  }
  if (garbage) {
    add('garbage', 'sanitation', 'Clear garbage');
  }
  if (deadAnimal) {
    add('dead_animal', 'sanitation', 'Remove dead animal');
  }

  const hasRepair = defs.some((d) => d.key === 'repair_lines');
  if (powerOut || hasRepair || electricalDanger) {
    const otherKeys = defs.map((d) => d.key);
    add('restore_power', 'energy', 'Restore power', otherKeys);
  }

  if (defs.length === 0) {
    add(
      'needs_review',
      'needs_review',
      'Needs review — route to the right department'
    );
  }

  return defs;
}

function isNeverLocked(ticket) {
  return NEVER_LOCKED_DEPARTMENTS.has(ticket.department);
}

export async function syncTicketsForIncident(
  incident,
  { electricalDangerRaised = false } = {}
) {
  if (!incident.situation) {
    incident.situation = deriveSituationFromLegacy(incident.type);
    if (typeof incident.save === 'function') {
      await incident.save();
    }
  }

  const defs = planTickets(incident.situation);
  const tickets = await Ticket.find({ incidentId: incident._id }).sort({
    step: 1,
  });
  const byKey = new Map(
    tickets.filter((t) => t.key).map((t) => [t.key, t])
  );
  let nextStep = tickets.reduce((max, t) => Math.max(max, t.step), 0);

  for (const def of defs) {
    let ticket = byKey.get(def.key);
    if (!ticket) {
      nextStep += 1;
      ticket = await Ticket.create({
        incidentId: incident._id,
        key: def.key,
        department: def.department,
        action: def.action,
        step: nextStep,
        dependsOn: [],
        status: 'locked',
      });
      byKey.set(def.key, ticket);
      tickets.push(ticket);
    } else {
      ticket.department = def.department;
      ticket.action = def.action;
    }
  }

  for (const def of defs) {
    const ticket = byKey.get(def.key);
    if (!ticket) continue;
    ticket.dependsOn = def.dependsOn
      .map((key) => byKey.get(key))
      .filter(Boolean)
      .map((t) => t._id);
  }

  if (electricalDangerRaised) {
    const isolate = byKey.get('isolate');
    if (isolate && isolate.status === 'done') {
      isolate.status = 'ready';
    }
  }

  const byId = new Map(tickets.map((t) => [String(t._id), t]));
  const ordered = [...tickets].sort((a, b) => a.step - b.step);
  for (const ticket of ordered) {
    if (ticket.status === 'done') continue;
    if (isNeverLocked(ticket)) {
      ticket.status = 'ready';
      continue;
    }
    const deps = ticket.dependsOn || [];
    const allDone = deps.every(
      (depId) => byId.get(String(depId))?.status === 'done'
    );
    ticket.status = allDone ? 'ready' : 'locked';
  }

  for (const ticket of ordered) {
    if (ticket.isModified()) {
      await ticket.save();
    }
  }

  return ordered;
}

export async function createTicketsForIncident(incident) {
  return syncTicketsForIncident(incident);
}

export async function completeTicket(ticketId) {
  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    return { ok: false, status: 400, error: 'Invalid ticket ID.' };
  }

  const ticket = await Ticket.findById(ticketId);
  if (!ticket) {
    return { ok: false, status: 404, error: 'Ticket not found.' };
  }

  if (ticket.status === 'locked') {
    return {
      ok: false,
      status: 409,
      error: 'Ticket is locked until its prerequisite steps are completed.',
    };
  }

  if (ticket.status === 'done') {
    return { ok: false, status: 409, error: 'Ticket is already done.' };
  }

  ticket.status = 'done';
  await ticket.save();

  const tickets = await Ticket.find({ incidentId: ticket.incidentId }).sort({
    step: 1,
  });
  const byId = new Map(tickets.map((t) => [String(t._id), t]));
  const unlocked = [];

  for (const t of tickets) {
    if (t.status === 'done') continue;
    const allDone = (t.dependsOn || []).every(
      (depId) => byId.get(String(depId))?.status === 'done'
    );
    const nextStatus = isNeverLocked(t) || allDone ? 'ready' : 'locked';
    if (t.status !== nextStatus) {
      t.status = nextStatus;
      await t.save();
      if (nextStatus === 'ready') unlocked.push(t);
    }
  }

  const remaining = tickets.filter((t) => t.status !== 'done').length;
  const incident = await Incident.findById(ticket.incidentId);
  if (incident && remaining === 0) {
    incident.status = 'awaiting_verification';
    await incident.save();
  }

  return {
    ok: true,
    ticket,
    unlockedTicket: unlocked[0] || null,
    unlockedTickets: unlocked,
    incident,
  };
}
