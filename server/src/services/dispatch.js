import mongoose from 'mongoose';
import { Incident } from '../models/Incident.js';
import { Ticket } from '../models/Ticket.js';

export const TICKET_TEMPLATES = {
  live_wire_water: [
    { department: 'energy', step: 1, action: 'Isolate feeder' },
    { department: 'water', step: 2, action: 'Drain water and shut valve' },
    { department: 'energy', step: 3, action: 'Restore transformer' },
  ],
  fallen_pole: [
    {
      department: 'energy',
      step: 1,
      action: 'Clear fallen pole and restore line',
    },
  ],
  power_outage: [
    {
      department: 'energy',
      step: 1,
      action: 'Inspect feeder and restore power',
    },
  ],
  water_leak: [
    { department: 'water', step: 1, action: 'Shut valve and repair leak' },
  ],
  blocked_drain: [
    { department: 'municipal', step: 1, action: 'Clear blocked drain' },
  ],
};

export async function createTicketsForIncident(incident) {
  const existing = await Ticket.find({ incidentId: incident._id }).sort({
    step: 1,
  });
  if (existing.length > 0) {
    return existing;
  }

  const template = TICKET_TEMPLATES[incident.type] || [];
  const created = [];
  let previousId = null;

  for (const item of template) {
    const ticket = await Ticket.create({
      incidentId: incident._id,
      department: item.department,
      step: item.step,
      action: item.action,
      dependsOn: previousId,
      status: item.step === 1 ? 'ready' : 'locked',
    });
    created.push(ticket);
    previousId = ticket._id;
  }

  return created;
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
      error: 'Ticket is locked until its prerequisite step is completed.',
    };
  }

  if (ticket.status === 'done') {
    return { ok: false, status: 409, error: 'Ticket is already done.' };
  }

  ticket.status = 'done';
  await ticket.save();

  const unlockedTicket = await Ticket.findOneAndUpdate(
    { dependsOn: ticket._id, status: 'locked' },
    { $set: { status: 'ready' } },
    { returnDocument: 'after' }
  );

  const remaining = await Ticket.countDocuments({
    incidentId: ticket.incidentId,
    status: { $ne: 'done' },
  });

  const incident = await Incident.findById(ticket.incidentId);
  if (incident && remaining === 0) {
    incident.status = 'awaiting_verification';
    incident.verifications = [];
    await incident.save();
  }

  return {
    ok: true,
    ticket,
    unlockedTicket: unlockedTicket || null,
    incident,
  };
}
