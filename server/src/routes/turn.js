import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Landmark } from '../models/Landmark.js';
import { Session } from '../models/Session.js';
import {
  classifyIncidentTypeFallback,
  runAgentTurn,
} from '../services/agent.js';
import {
  createNeedsReviewIncident,
  createOrMergeGeocodedIncident,
  createOrMergeIncident,
  getMockEtaMinutes,
} from '../services/dedup.js';
import { createTicketsForIncident } from '../services/dispatch.js';
import { geocodePlace } from '../services/geocode.js';
import { resolveLandmark } from '../services/landmarks.js';
import {
  ambiguousLandmarkReply,
  askNearbyLandmarkReply,
  confirmLandmarkReply,
  createdReply,
  deniedLandmarkReply,
  detectLanguage,
  fallbackBusyReply,
  geocodedConfirmReply,
  landmarkMissingReply,
  mergedReply,
  needsReviewCreatedReply,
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
  'ledhu',
  'kaadu',
  'kaadhu',
  'kadu',
  'కాదు',
  'లేదు',
  'తప్పు',
]);

const CONFIRM_FILLERS = new Set([
  'daggara',
  'deggara',
  'pakkana',
  'lo',
  'near',
  'opp',
  'opposite',
  'beside',
  'దగ్గర',
  'పక్కన',
  'లో',
]);

// A reply is only a clear "yes"/"no" when every meaningful word is a
// confirmation word. Anything else (e.g. "kaadu, Simhachalam daggara") is a
// correction for the agent to interpret.
export function classifyConfirmation(text) {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\u0C00-\u0C7F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'other';

  const tokens = cleaned
    .split(' ')
    .filter((t) => t && !CONFIRM_FILLERS.has(t));

  if (tokens.length === 0) return 'other';

  const hasYes = tokens.some((t) => CONFIRM_YES.has(t));
  const hasNo = tokens.some((t) => CONFIRM_NO.has(t));
  const allYes = tokens.every((t) => CONFIRM_YES.has(t));
  const allNo = tokens.every((t) => CONFIRM_NO.has(t));

  if (hasYes && !hasNo && allYes) return 'yes';
  if (hasNo && !hasYes && allNo) return 'no';
  return 'other';
}

const EMPTY_DRAFT = {
  type: null,
  landmarkId: null,
  landmarkText: '',
  lat: null,
  lng: null,
  source: null,
  awaiting: null,
  nearbyAsked: false,
  originalText: '',
};

function clearDraft(session) {
  session.draft = { ...EMPTY_DRAFT };
}

function plainDraft(draft) {
  const source = draft?.toObject ? draft.toObject() : { ...(draft || {}) };
  return { ...EMPTY_DRAFT, ...source };
}

function seededDraft(type, landmark, originalText) {
  return {
    ...EMPTY_DRAFT,
    type,
    landmarkId: landmark._id,
    landmarkText: landmark.name,
    source: 'seeded',
    awaiting: 'confirm',
    originalText,
  };
}

function geocodedDraft(type, placeName, geo, originalText) {
  return {
    ...EMPTY_DRAFT,
    type,
    landmarkId: null,
    landmarkText: placeName,
    lat: geo.lat,
    lng: geo.lng,
    source: 'geocoded',
    awaiting: 'confirm',
    originalText,
  };
}

function nearbyDraft(type, landmarkText, originalText) {
  return {
    ...EMPTY_DRAFT,
    type,
    landmarkId: null,
    landmarkText,
    source: null,
    awaiting: 'nearby',
    nearbyAsked: true,
    originalText,
  };
}

export async function processTextTurn({
  callerId,
  text,
  llmClient,
  onIncidentUpdated,
  geocoder = geocodePlace,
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

  async function replyWith(reply, { incidentId = null, safety = false } = {}) {
    session.messages.push({ role: 'user', text });
    session.messages.push({ role: 'assistant', text: reply });
    if (incidentId) {
      session.incidentId = incidentId;
    }
    await session.save();
    return {
      reply,
      incidentId: incidentId ? String(incidentId) : null,
      safety,
    };
  }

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

  async function safeGeocode(query) {
    try {
      const geo = await geocoder(query);
      if (
        geo &&
        Number.isFinite(geo.lat) &&
        Number.isFinite(geo.lng)
      ) {
        return geo;
      }
    } catch {
      // Geocoder failures fall through to the nearby-landmark question.
    }
    return null;
  }

  async function createSeededIncident(type, landmark) {
    const { incident, merged } = await createOrMergeIncident({
      type,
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
          type,
          households: incident.households,
          etaMinutes: incident.etaMinutes,
        })
      : createdReply(lang, {
          landmarkName: landmark.name,
          type,
          etaMinutes: incident.etaMinutes,
        });
    emitUpdate(incident._id);
    return { reply, incidentId: incident._id };
  }

  async function createGeocodedIncident(draft) {
    const { incident, merged } = await createOrMergeGeocodedIncident({
      type: draft.type,
      lat: draft.lat,
      lng: draft.lng,
      landmarkText: draft.landmarkText,
      callerId,
      safetyWarned: session.safetyWarned,
    });
    if (!merged) {
      await createTicketsForIncident(incident);
    }
    const reply = merged
      ? mergedReply(lang, {
          landmarkName: draft.landmarkText,
          type: draft.type,
          households: incident.households,
          etaMinutes: incident.etaMinutes,
        })
      : createdReply(lang, {
          landmarkName: draft.landmarkText,
          type: draft.type,
          etaMinutes: incident.etaMinutes,
        });
    emitUpdate(incident._id);
    return { reply, incidentId: incident._id };
  }

  async function createNeedsReview(draft) {
    const exactWords = draft.originalText || draft.landmarkText || text;
    const { incident } = await createNeedsReviewIncident({
      type: draft.type,
      landmarkText: exactWords,
      callerId,
      safetyWarned: session.safetyWarned,
    });
    await createTicketsForIncident(incident);
    const reply = needsReviewCreatedReply(lang, {
      landmarkText: exactWords,
      etaMinutes: incident.etaMinutes,
    });
    emitUpdate(incident._id);
    return { reply, incidentId: incident._id };
  }

  // Resolve a place for a known incident type: seeded landmarks first, then
  // Nominatim geocoding, then ask once for a nearby landmark.
  async function handlePlaceForType(type, landmarkText, originalText) {
    let match = await resolveLandmark(landmarkText);
    if (match.status === 'none' && originalText && originalText !== landmarkText) {
      // The LLM may extract a paraphrased place; retry with the caller's text.
      match = await resolveLandmark(originalText);
    }

    if (match.status === 'matched') {
      session.draft = seededDraft(type, match.landmark, originalText);
      return confirmLandmarkReply(lang, {
        landmarkName: match.landmark.name,
        type,
      });
    }

    if (match.status === 'ambiguous') {
      clearDraft(session);
      const names = match.matches
        .slice(0, 4)
        .map((m) => m.name)
        .join(', ');
      return ambiguousLandmarkReply(lang, names);
    }

    const geo = await safeGeocode(landmarkText);
    if (geo) {
      const placeName = geo.name || geo.displayName || landmarkText;
      session.draft = geocodedDraft(type, placeName, geo, originalText);
      return geocodedConfirmReply(lang, { placeName });
    }

    session.draft = nearbyDraft(type, landmarkText, originalText);
    return askNearbyLandmarkReply(lang);
  }

  // 2. Pending draft confirmation
  if (session.draft?.type && session.draft?.awaiting === 'confirm') {
    const confirmation = classifyConfirmation(text);

    if (confirmation === 'yes') {
      const draft = plainDraft(session.draft);

      if (
        draft.source === 'geocoded' &&
        Number.isFinite(draft.lat) &&
        Number.isFinite(draft.lng)
      ) {
        clearDraft(session);
        const created = await createGeocodedIncident(draft);
        return replyWith(created.reply, { incidentId: created.incidentId });
      }

      const landmark = draft.landmarkId
        ? await Landmark.findById(draft.landmarkId)
        : null;
      if (!landmark) {
        clearDraft(session);
        return replyWith(landmarkMissingReply(lang));
      }

      clearDraft(session);
      const created = await createSeededIncident(draft.type, landmark);
      return replyWith(created.reply, { incidentId: created.incidentId });
    }

    if (confirmation === 'no') {
      clearDraft(session);
      return replyWith(deniedLandmarkReply(lang));
    }

    // Not a clear yes/no: let Gemini interpret it as a correction or question
    // without discarding the pending draft.
    const history = session.messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const handleCreateIncident = async ({ type, landmarkText }) => {
      const reply = await handlePlaceForType(type, landmarkText, text);
      return { skipFollowUp: true, incidentId: null, reply };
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
      const existingType = session.draft.type;
      const match = await resolveLandmark(text);
      if (match.status === 'matched') {
        session.draft = seededDraft(existingType, match.landmark, text);
        result = {
          reply: confirmLandmarkReply(lang, {
            landmarkName: match.landmark.name,
            type: existingType,
          }),
          incidentId: null,
          safety: false,
        };
      } else if (match.status === 'ambiguous') {
        const names = match.matches
          .slice(0, 4)
          .map((m) => m.name)
          .join(', ');
        result = {
          reply: ambiguousLandmarkReply(lang, names),
          incidentId: null,
          safety: false,
        };
      } else {
        result = {
          reply: fallbackBusyReply(lang),
          incidentId: null,
          safety: false,
        };
      }
    }

    return replyWith(result.reply, {
      incidentId: result.incidentId,
      safety: Boolean(result.safety),
    });
  }

  // 3. Waiting for a nearby landmark after geocoding failed (asked only once)
  if (session.draft?.type && session.draft?.awaiting === 'nearby') {
    const draft = plainDraft(session.draft);

    const match = await resolveLandmark(text);
    if (match.status === 'matched') {
      session.draft = seededDraft(draft.type, match.landmark, draft.originalText);
      return replyWith(
        confirmLandmarkReply(lang, {
          landmarkName: match.landmark.name,
          type: draft.type,
        })
      );
    }

    if (match.status === 'ambiguous') {
      const names = match.matches
        .slice(0, 4)
        .map((m) => m.name)
        .join(', ');
      return replyWith(ambiguousLandmarkReply(lang, names));
    }

    const geo = await safeGeocode(text);
    if (geo) {
      const placeName = geo.name || geo.displayName || text;
      session.draft = geocodedDraft(
        draft.type,
        placeName,
        geo,
        draft.originalText
      );
      return replyWith(geocodedConfirmReply(lang, { placeName }));
    }

    clearDraft(session);
    const created = await createNeedsReview(draft);
    return replyWith(created.reply, { incidentId: created.incidentId });
  }

  // 4. Normal agent turn (resolves landmark and requests confirmation before creating)
  const history = session.messages.map((m) => ({
    role: m.role,
    text: m.text,
  }));

  const handleCreateIncident = async ({ type, landmarkText }) => {
    const reply = await handlePlaceForType(type, landmarkText, text);
    return { skipFollowUp: true, incidentId: null, reply };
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
      const reply = await handlePlaceForType(
        fallbackType,
        text.slice(0, 120),
        text
      );
      result = { reply, incidentId: null, safety: false };
    } else {
      result = {
        reply: fallbackBusyReply(lang),
        incidentId: null,
        safety: false,
      };
    }
  }

  return replyWith(result.reply, {
    incidentId: result.incidentId,
    safety: Boolean(result.safety),
  });
}

export const MAX_CALLER_ID_LENGTH = 100;
export const MAX_TEXT_LENGTH = 500;

export function createTurnRouter({ llmClient, onIncidentUpdated, geocoder } = {}) {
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
        geocoder,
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
