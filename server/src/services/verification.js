import mongoose from 'mongoose';
import { Incident } from '../models/Incident.js';
import { Ticket } from '../models/Ticket.js';
import { getMockEtaMinutes, makeActiveKey } from './dedup.js';

const NO_WORDS = [
  'no',
  'nope',
  'not',
  'never',
  'still',
  'yet',
  'ledu',
  'raledu',
  'raaledu',
  'ravaledu',
  'kaledu',
  'kaaledu',
  'kaadu',
  'kadu',
  'inka',
  'problem',
  'same',
  'worse',
  'pending',
  'broken',
  'unfixed',
  'nahi',
  'nahin',
  'nahī',
];

const NO_TELUGU = [
  'లేదు',
  'రాలేదు',
  'కాలేదు',
  'కాదు',
  'ఇంకా',
  'మళ్ళీ',
  'మళ్లీ',
  'రావట్లేదు',
];

const NO_HINDI = ['नहीं', 'नही', 'नहीं आया', 'नहीं आई'];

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
  'haan',
  'haanji',
  'theek',
  'thik',
  'aaya',
  'aayi',
  'gaya',
  'gayi',
  'hua',
  'hui',
];

const YES_TELUGU = [
  'అవును',
  'వచ్చింది',
  'వచ్చేసింది',
  'అయ్యింది',
  'అయిపోయింది',
  'బాగుంది',
  'సరిపోయింది',
  'ఓకే',
  'సరే',
];

const YES_HINDI = ['हाँ', 'हां', 'ठीक', 'आया', 'आई', 'हो गया', 'हो गई'];

export function classifyVerificationAnswer(answer) {
  if (typeof answer !== 'string') {
    return 'unclear';
  }

  const cleaned = answer
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/n't\b/g, ' not')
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
    NO_TELUGU.some((term) => cleaned.includes(term)) ||
    NO_HINDI.some((term) => cleaned.includes(term))
  ) {
    return 'no';
  }

  if (
    tokens.some((t) => YES_WORDS.includes(t)) ||
    YES_TELUGU.some((term) => cleaned.includes(term)) ||
    YES_HINDI.some((term) => cleaned.includes(term))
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

  const reporters = Array.isArray(incident.reporters) ? incident.reporters : [];
  if (!reporters.includes(cleanCallerId)) {
    return {
      ok: false,
      status: 403,
      error: 'Only the original reporters can verify this incident.',
    };
  }

  const cleanAnswer = typeof answer === 'string' ? answer.trim() : '';
  const verdict = classifyVerificationAnswer(cleanAnswer);

  const currentRound = incident.verificationRound ?? 0;
  const list = Array.isArray(incident.verifications)
    ? [...incident.verifications]
    : [];
  const entry = {
    callerId: cleanCallerId,
    answer: cleanAnswer,
    verdict,
    round: currentRound,
    respondedAt: new Date(),
  };
  const existingIdx = list.findIndex(
    (v) => v.callerId === cleanCallerId && (v.round ?? 0) === currentRound
  );
  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.push(entry);
  }
  incident.verifications = list;

  const current = list.filter((v) => (v.round ?? 0) === currentRound);
  const hasNo = current.some((v) => v.verdict === 'no');

  if (verdict === 'no' || hasNo) {
    const wasReopened = incident.status === 'reopened';
    incident.status = 'reopened';
    incident.priority = raisePriorityOneLevel(incident.priority);
    incident.etaMinutes = getMockEtaMinutes(incident.priority);

    if (!wasReopened) {
      // Start a fresh verification round so every reporter must confirm the
      // new fix; earlier rounds stay in the history.
      incident.verificationRound = currentRound + 1;
    }

    const NEVER_LOCKED = new Set(['medical', 'fire', 'gas', 'police']);
    const tickets = await Ticket.find({ incidentId: incident._id }).sort({
      step: 1,
    });
    for (const ticket of tickets) {
      const noDeps = !ticket.dependsOn || ticket.dependsOn.length === 0;
      ticket.status =
        noDeps || NEVER_LOCKED.has(ticket.department) ? 'ready' : 'locked';
      await ticket.save();
    }
  } else if (incident.status === 'awaiting_verification') {
    // Verified only when every reporter has answered "yes" in this round.
    const allYes =
      reporters.length > 0 &&
      reporters.every((id) =>
        current.some((v) => v.callerId === id && v.verdict === 'yes')
      );
    if (allYes && !hasNo) {
      incident.status = 'verified';
    }
  }

  if (incident.status === 'verified') {
    incident.activeKey = null;
  } else if (
    incident.status === 'reopened' &&
    !incident.activeKey &&
    incident.feederId
  ) {
    incident.activeKey = makeActiveKey(incident.type, incident.feederId);
  }

  try {
    await incident.save();
  } catch (err) {
    // Another active incident for the same type/feeder already holds the key.
    if (err?.code === 11000 && incident.status !== 'verified') {
      incident.activeKey = null;
      await incident.save();
    } else {
      throw err;
    }
  }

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
