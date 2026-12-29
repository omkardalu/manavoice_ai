import mongoose from 'mongoose';
import { Incident } from '../models/Incident.js';
import { Ticket } from '../models/Ticket.js';
import { getMockEtaMinutes } from './dedup.js';

const NO_WORDS = [
  'no',
  'nope',
  'not',
  'still',
  'ledu',
  'raledu',
  'raaledu',
  'kaledu',
  'kaaledu',
  'kaadu',
  'kadu',
  'inka',
  'problem',
  'same',
  'worse',
];

const NO_TELUGU = ['లేదు', 'రాలేదు', 'కాలేదు', 'కాదు', 'ఇంకా', 'మళ్ళీ', 'మళ్లీ'];

const YES_WORDS = [
  'yes',
  'yep',
  'yeah',
  'fixed',
  'done',
  'restored',
  'working',
  'came',
  'avunu',
  'ochindi',
  'vacchindi',
  'vachindi',
  'vachesindi',
  'ayyindi',
  'bagundi',
  'ok',
  'okay',
  'sare',
  'sari',
];

const YES_TELUGU = [
  'అవును',
  'వచ్చింది',
  'వచ్చేసింది',
  'అయ్యింది',
  'బాగుంది',
  'సరిపోయింది',
  'ఓకే',
  'సరే',
];

export function classifyVerificationAnswer(answer) {
  if (typeof answer !== 'string') {
    return 'unclear';
  }

  const cleaned = answer
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\u0C00-\u0C7F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return 'unclear';
  }

  const tokens = cleaned.split(' ');

  // Any negative signal wins so a failure is never falsely verified
  if (
    tokens.some((t) => NO_WORDS.includes(t)) ||
    NO_TELUGU.some((term) => cleaned.includes(term))
  ) {
    return 'no';
  }

  if (
    tokens.some((t) => YES_WORDS.includes(t)) ||
    YES_TELUGU.some((term) => cleaned.includes(term))
  ) {
    return 'yes';
  }

  return 'unclear';
}

export function raisePriorityOneLevel(priority) {
  if (priority === 'normal') return 'high';
  if (priority === 'high') return 'critical';
  return 'critical';
}

export async function verifyIncident({ incidentId, callerId, answer = '' }) {
  if (!mongoose.Types.ObjectId.isValid(incidentId)) {
    return { ok: false, status: 400, error: 'Invalid incident ID.' };
  }
  const cleanCallerId = typeof callerId === 'string' ? callerId.trim() : '';
  if (!cleanCallerId) {
    return { ok: false, status: 400, error: 'callerId is required.' };
  }

  const incident = await Incident.findById(incidentId);
  if (!incident) {
    return { ok: false, status: 404, error: 'Incident not found.' };
  }

  const cleanAnswer = typeof answer === 'string' ? answer.trim() : '';
  const verdict = classifyVerificationAnswer(cleanAnswer);

  const list = Array.isArray(incident.verifications)
    ? [...incident.verifications]
    : [];
  const existingIdx = list.findIndex((v) => v.callerId === cleanCallerId);
  const entry = {
    callerId: cleanCallerId,
    answer: cleanAnswer,
    verdict,
    respondedAt: new Date(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.push(entry);
  }
  incident.verifications = list;

  const hasNo = list.some((v) => v.verdict === 'no');
  const hasYes = list.some((v) => v.verdict === 'yes');

  if (verdict === 'no' || hasNo) {
    incident.status = 'reopened';
    incident.priority = raisePriorityOneLevel(incident.priority);
    incident.etaMinutes = getMockEtaMinutes(incident.priority);

    const tickets = await Ticket.find({ incidentId: incident._id }).sort({
      step: 1,
    });
    for (const ticket of tickets) {
      ticket.status = ticket.step === 1 ? 'ready' : 'locked';
      await ticket.save();
    }
  } else if (incident.status === 'awaiting_verification') {
    if (hasYes && !hasNo) {
      incident.status = 'verified';
    }
  }

  await incident.save();

  const updatedTickets = await Ticket.find({ incidentId: incident._id })
    .sort({ step: 1 })
    .lean();

  return {
    ok: true,
    verdict,
    incident,
    tickets: updatedTickets,
  };
}
