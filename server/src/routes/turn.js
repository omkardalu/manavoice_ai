import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Landmark } from '../models/Landmark.js';
import { Session } from '../models/Session.js';
import {
  classifyIncidentTypeFallback,
  runAgentTurn,
} from '../services/agent.js';
import { createOrMergeIncident, getMockEtaMinutes } from '../services/dedup.js';
import { createTicketsForIncident } from '../services/dispatch.js';
import { resolveLandmark } from '../services/landmarks.js';
import {
  ambiguousLandmarkReply,
  confirmLandmarkReply,
  createdReply,
  deniedLandmarkReply,
  detectLanguage,
  fallbackBusyReply,
  landmarkMissingReply,
  mergedReply,
  unknownLandmarkReply,
} from '../services/replies.js';
import { detectHazard, SAFETY_WARNING_TE } from '../services/safety.js';

const CONFIRM_YES = new Set([
  'yes',
  'yep',
  'yeah',
  'y',
  'ok',
  'okay',
  'correct',
  'confirm',
  'avunu',
  'ha',
  'haa',
  'haan',
  'sari',
  'sare',
  'అవును',
  'సరే',
  'కరెక్ట్',
  'ఓకే',
]);

const CONFIRM_NO = new Set([
  'no',
  'nope',
  'n',
  'wrong',
  'ledu',
  'kaadu',
  'kadu',
  'కాదు',
  'లేదు',
  'తప్పు',
]);

function classifyConfirmation(text) {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\u0C00-\u0C7F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'other';
  const tokens = cleaned.split(' ');
  if (
    tokens.length <= 3 &&
    tokens.some((t) => CONFIRM_YES.has(t)) &&
    !tokens.some((t) => CONFIRM_NO.has(t))
  ) {
    return 'yes';
  }
  if (tokens.length <= 3 && tokens.some((t) => CONFIRM_NO.has(t))) {
    return 'no';
  }
  return 'other';
}

export async function processTextTurn({
  callerId,
  text,
  llmClient,
  onIncidentUpdated,
}) {
  const emitUpdate = (incidentId) => {
    if (typeof onIncidentUpdated === 'function' && incidentId) {
      onIncidentUpdated({ incidentId: String(incidentId) });
    }
  };

  let session = await Session.findOne({ callerId });
  if (!session) {
    session = new Session({ callerId, messages: [] });
  }

  if (detectLanguage(text) === 'te') {
    session.language = 'te';
  }
  const lang = session.language || 'tenglish';

  // 1. Pure-code safety interception runs before everything else
  if (detectHazard(text) && !session.safetyWarned) {
    session.safetyWarned = true;

    if (session.incidentId) {
      await Incident.findByIdAndUpdate(session.incidentId, {
        $set: {
          priority: 'critical',
          etaMinutes: getMockEtaMinutes('critical'),
        },
      });
      emitUpdate(session.incidentId);
    }

    session.messages.push({ role: 'user', text });
    session.messages.push({ role: 'assistant', text: SAFETY_WARNING_TE });
    await session.save();

    return {
      reply: SAFETY_WARNING_TE,
      incidentId: session.incidentId ? session.incidentId.toString() : null,
      safety: true,
    };
  }

  // 2. Check confirmation of a pending draft location before creating any incident
  if (session.draft?.type && session.draft?.landmarkId) {
    const confirmation = classifyConfirmation(text);

    if (confirmation === 'yes') {
      const landmark = await Landmark.findById(session.draft.landmarkId);
      if (!landmark) {
        session.draft = { type: null, landmarkId: null };
        const reply = landmarkMissingReply(lang);
        session.messages.push({ role: 'user', text });
        session.messages.push({ role: 'assistant', text: reply });
        await session.save();
        return { reply, incidentId: null, safety: false };
      }

      const { incident, merged } = await createOrMergeIncident({
        type: session.draft.type,
        landmark,
        callerId,
        safetyWarned: session.safetyWarned,
      });
      if (!merged) {
        await createTicketsForIncident(incident);
      }

      const reply = merged
        ? mergedReply(lang, {
            landmarkName: landmark.name,
            type: session.draft.type,
            households: incident.households,
            etaMinutes: incident.etaMinutes,
          })
        : createdReply(lang, {
            landmarkName: landmark.name,
            type: session.draft.type,
            etaMinutes: incident.etaMinutes,
          });

      session.draft = { type: null, landmarkId: null };
      session.incidentId = incident._id;
      session.messages.push({ role: 'user', text });
      session.messages.push({ role: 'assistant', text: reply });
      await session.save();

      emitUpdate(incident._id);

      return {
        reply,
        incidentId: incident._id.toString(),
        safety: false,
      };
    }

    if (confirmation === 'no') {
      session.draft = { type: null, landmarkId: null };
      const reply = deniedLandmarkReply(lang);
      session.messages.push({ role: 'user', text });
      session.messages.push({ role: 'assistant', text: reply });
      await session.save();

      return {
        reply,
        incidentId: null,
        safety: false,
      };
    }

    session.draft = { type: null, landmarkId: null };
  }

  // 3. Normal agent turn (resolves landmark and requests confirmation before creating)
  const history = session.messages.map((m) => ({
    role: m.role,
    text: m.text,
  }));

  const handleCreateIncident = async ({ type, landmarkText }) => {
    let match = await resolveLandmark(landmarkText);
    if (match.status === 'none') {
      // The LLM may extract a paraphrased place; retry with the caller's text.
      match = await resolveLandmark(text);
    }

    if (match.status === 'none') {
      session.draft = { type: null, landmarkId: null };
      return {
        skipFollowUp: true,
        incidentId: null,
        reply: unknownLandmarkReply(lang, landmarkText),
      };
    }

    if (match.status === 'ambiguous') {
      session.draft = { type: null, landmarkId: null };
      const names = match.matches
        .slice(0, 4)
        .map((m) => m.name)
        .join(', ');
      return {
        skipFollowUp: true,
        incidentId: null,
        reply: ambiguousLandmarkReply(lang, names),
      };
    }

    session.draft = {
      type,
      landmarkId: match.landmark._id,
    };

    return {
      skipFollowUp: true,
      incidentId: null,
      reply: confirmLandmarkReply(lang, {
        landmarkName: match.landmark.name,
        type,
      }),
    };
  };

  let result;
  try {
    result = await runAgentTurn({
      text,
      messages: history,
      llmClient,
      onCreateIncident: handleCreateIncident,
    });
  } catch (err) {
    console.error('Agent error, using deterministic fallback:', err.message);
    const fallbackType = classifyIncidentTypeFallback(text);
    if (fallbackType) {
      result = await handleCreateIncident({
        type: fallbackType,
        landmarkText: text.slice(0, 120),
      });
    } else {
      result = {
        reply: fallbackBusyReply(lang),
        incidentId: null,
        safety: false,
      };
    }
  }

  session.messages.push({ role: 'user', text });
  session.messages.push({ role: 'assistant', text: result.reply });
  if (result.incidentId) {
    session.incidentId = result.incidentId;
  }
  await session.save();

  return {
    reply: result.reply,
    incidentId: result.incidentId,
    safety: Boolean(result.safety),
  };
}

export const MAX_CALLER_ID_LENGTH = 100;
export const MAX_TEXT_LENGTH = 500;

export function createTurnRouter({ llmClient, onIncidentUpdated } = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    const callerId =
      typeof req.body?.callerId === 'string' ? req.body.callerId.trim() : '';
    const text =
      typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (callerId.length > MAX_CALLER_ID_LENGTH) {
      return res.status(400).json({
        error: `callerId must be ${MAX_CALLER_ID_LENGTH} characters or fewer.`,
      });
    }
    if (text.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({
        error: `text must be ${MAX_TEXT_LENGTH} characters or fewer.`,
      });
    }

    if (!callerId || !text) {
      return res.status(400).json({
        error: 'Both callerId and text are required.',
      });
    }

    try {
      const result = await processTextTurn({
        callerId,
        text,
        llmClient,
        onIncidentUpdated,
      });
      return res.json(result);
    } catch (err) {
      console.error('Turn error:', err.message);
      return res.status(502).json({
        error: 'Could not process the message right now. Please try again.',
      });
    }
  });

  return router;
}
