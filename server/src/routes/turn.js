import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Landmark } from '../models/Landmark.js';
import { Session } from '../models/Session.js';
import { runAgentTurn } from '../services/agent.js';
import { createOrMergeIncident, getMockEtaMinutes } from '../services/dedup.js';
import { createTicketsForIncident } from '../services/dispatch.js';
import { resolveLandmark } from '../services/landmarks.js';
import { detectHazard, SAFETY_WARNING_TE } from '../services/safety.js';

const TYPE_LABELS = {
  live_wire_water: 'live wire in water',
  fallen_pole: 'fallen pole',
  power_outage: 'power outage',
  water_leak: 'water leak',
  blocked_drain: 'blocked drain',
};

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
  if (tokens.length <= 3 && tokens.some((t) => CONFIRM_YES.has(t)) && !tokens.some((t) => CONFIRM_NO.has(t))) {
    return 'yes';
  }
  if (tokens.length <= 3 && tokens.some((t) => CONFIRM_NO.has(t))) {
    return 'no';
  }
  return 'other';
}

export function createTurnRouter({ llmClient, onIncidentUpdated } = {}) {
  const emitUpdate = (incidentId) => {
    if (typeof onIncidentUpdated === 'function' && incidentId) {
      onIncidentUpdated({ incidentId: String(incidentId) });
    }
  };
  const router = Router();

  router.post('/', async (req, res) => {
    const callerId =
      typeof req.body?.callerId === 'string' ? req.body.callerId.trim() : '';
    const text =
      typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (!callerId || !text) {
      return res.status(400).json({
        error: 'Both callerId and text are required.',
      });
    }

    try {
      let session = await Session.findOne({ callerId });
      if (!session) {
        session = new Session({ callerId, messages: [] });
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

        return res.json({
          reply: SAFETY_WARNING_TE,
          incidentId: session.incidentId ? session.incidentId.toString() : null,
          safety: true,
        });
      }

      // 2. Check confirmation of a pending draft location before creating any incident
      if (session.draft?.type && session.draft?.landmarkId) {
        const confirmation = classifyConfirmation(text);

        if (confirmation === 'yes') {
          const landmark = await Landmark.findById(session.draft.landmarkId);
          if (!landmark) {
            session.draft = { type: null, landmarkId: null };
            const reply =
              'Aa landmark dorakaledu. Dayachesi mee daggara unna correct landmark cheppagalara?';
            session.messages.push({ role: 'user', text });
            session.messages.push({ role: 'assistant', text: reply });
            await session.save();
            return res.json({ reply, incidentId: null, safety: false });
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

          const typeLabel = TYPE_LABELS[session.draft.type] || session.draft.type;
          const etaLabel = `Mock ETA: ${incident.etaMinutes} min.`;
          const reply = merged
            ? `${landmark.name} daggara unna ${typeLabel} report lo mee call add chesamu (households: ${incident.households}). ${etaLabel}`
            : `${landmark.name} daggara ${typeLabel} report register chesamu. ${etaLabel}`;

          session.draft = { type: null, landmarkId: null };
          session.incidentId = incident._id;
          session.messages.push({ role: 'user', text });
          session.messages.push({ role: 'assistant', text: reply });
          await session.save();

          emitUpdate(incident._id);

          return res.json({
            reply,
            incidentId: incident._id.toString(),
            safety: false,
          });
        }

        if (confirmation === 'no') {
          session.draft = { type: null, landmarkId: null };
          const reply =
            'Sare, correct landmark leka area peru malli cheppagalara?';
          session.messages.push({ role: 'user', text });
          session.messages.push({ role: 'assistant', text: reply });
          await session.save();

          return res.json({
            reply,
            incidentId: null,
            safety: false,
          });
        }

        // Caller said something else; clear stale draft and let the agent handle it
        session.draft = { type: null, landmarkId: null };
      }

      // 3. Normal agent turn (resolves landmark and requests confirmation before creating)
      const history = session.messages.map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const result = await runAgentTurn({
        text,
        messages: history,
        llmClient,
        onCreateIncident: async ({ type, landmarkText }) => {
          const match = await resolveLandmark(landmarkText);

          if (match.status === 'none') {
            session.draft = { type: null, landmarkId: null };
            return {
              skipFollowUp: true,
              incidentId: null,
              reply: `"${landmarkText}" naa list lo ledu. Dayachesi daggara unna main landmark leka area peru cheppagalara?`,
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
              reply: `Idi ae area gurinchi? Options: ${names}. Dayachesi okati cheppandi.`,
            };
          }

          session.draft = {
            type,
            landmarkId: match.landmark._id,
          };

          const typeLabel = TYPE_LABELS[type] || type;
          return {
            skipFollowUp: true,
            incidentId: null,
            reply: `Meeru cheppindi "${match.landmark.name}" daggara ${typeLabel} — idi correct ena? (Yes / Avunu ani confirm cheyandi.)`,
          };
        },
      });

      session.messages.push({ role: 'user', text });
      session.messages.push({ role: 'assistant', text: result.reply });
      if (result.incidentId) {
        session.incidentId = result.incidentId;
      }
      await session.save();

      return res.json({
        reply: result.reply,
        incidentId: result.incidentId,
        safety: Boolean(result.safety),
      });
    } catch (err) {
      console.error('Turn error:', err.message);
      return res.status(502).json({
        error: 'Could not process the message right now. Please try again.',
      });
    }
  });

  return router;
}
