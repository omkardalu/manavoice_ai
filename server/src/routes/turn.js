import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Landmark } from '../models/Landmark.js';
import { Session } from '../models/Session.js';
import { Ticket } from '../models/Ticket.js';
import { getDepartment } from '../data/departments.js';
import {
  classifyIncidentTypeFallback,
  generateTriageReply,
  runAgentTurn,
} from '../services/agent.js';
import {
  createNeedsReviewIncident,
  createOrMergeIncident,
  createOrMergeSituationIncident,
  getMockEtaMinutes,
} from '../services/dedup.js';
import {
  createTicketsForIncident,
  syncTicketsForIncident,
} from '../services/dispatch.js';
import { geocodePlace } from '../services/geocode.js';
import { resolveLandmark } from '../services/landmarks.js';
import {
  applyFactAnswerToSituation,
  deriveSituationFromLegacy,
  emptySituation,
  isLifeDanger,
  mergeSituation,
  primaryTypeFromSituation,
} from '../services/situation.js';
import {
  ambiguousLandmarkReply,
  askNearbyLandmarkReply,
  createdReply,
  deniedLandmarkReply,
  detectLanguage,
  fallbackBusyReply,
  geocodedConfirmReply,
  getTypeLabel,
  landmarkMissingReply,
  mergedReply,
  needsReviewCreatedReply,
} from '../services/replies.js';
import { detectHazard, SAFETY_WARNING_TE } from '../services/safety.js';
import {
  MAX_NON_DANGER_QUESTIONS,
  TRIAGE_FACTS,
  URGENT_DANGER_WARNING,
  detectDanger,
  factsToAnswerList,
  getSafetyAdvice,
  isDangerType,
  isValidFact,
  nextUnknownFact,
} from '../services/triage.js';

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

function emptyTriage() {
  return {
    type: null,
    facts: {},
    askedFacts: [],
    lastAskedFact: null,
    questionCount: 0,
    danger: false,
    stage: null,
  };
}

function resetTriage(session) {
  session.triage = emptyTriage();
}

function plainTriage(triage) {
  const source = triage?.toObject ? triage.toObject() : { ...(triage || {}) };
  return { ...emptyTriage(), ...source, facts: { ...(source.facts || {}) } };
}

function locationFromDraft(draft) {
  if (
    draft.source === 'geocoded' &&
    Number.isFinite(draft.lat) &&
    Number.isFinite(draft.lng)
  ) {
    return {
      source: 'geocoded',
      landmarkId: null,
      landmarkText: draft.landmarkText,
      lat: draft.lat,
      lng: draft.lng,
    };
  }
  if (draft.landmarkId) {
    return {
      source: 'seeded',
      landmarkId: draft.landmarkId,
      landmarkText: draft.landmarkText,
      lat: null,
      lng: null,
    };
  }
  return null;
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
  session.situation = mergeSituation(session.situation || emptySituation(), {});

  const hazardNow = detectHazard(text) || detectDanger(text);
  const firstHazard = hazardNow && !session.safetyWarned;

  if (hazardNow) {
    session.safetyWarned = true;
    const hazardUpdate = { sparking: 'yes' };
    if (/\bwire\b|live\s*wire|తీగ|వైర్/i.test(text)) {
      hazardUpdate.liveWire = 'yes';
    }
    if (/\bpole\b|స్తంభం/i.test(text)) {
      hazardUpdate.fallenPole = 'yes';
    }
    session.situation = mergeSituation(
      session.situation || emptySituation(),
      hazardUpdate
    );
    if (session.triage?.stage || session.triage?.type) {
      session.triage.danger = true;
    }
    if (session.incidentId) {
      await Incident.findByIdAndUpdate(session.incidentId, {
        $set: {
          priority: 'critical',
          etaMinutes: getMockEtaMinutes('critical'),
        },
      });
      emitUpdate(session.incidentId);
    }
  }

  const history = () =>
    session.messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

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

  let firstHazardTurn = false;

  // 1. First hazard in a session: fixed warning first; if the location is
  // already clear, open a danger triage immediately.
  if (firstHazard && !session.triage?.stage && !session.draft?.awaiting) {
    const match = await resolveLandmark(text);
    if (match.status === 'matched') {
      // Location is already clear: let the agent extract the full situation
      // (Gemini), keeping danger=true so a ticket is created immediately.
      firstHazardTurn = true;
      session.triage = { ...emptyTriage(), danger: true };
    } else {
      session.triage = { ...emptyTriage(), danger: true, stage: 'collecting' };
      const question =
        lang === 'te'
          ? 'ఇది ఎక్కడ జరిగింది? దగ్గరలో ఉన్న ల్యాండ్‌మార్క్ చెప్పండి.'
          : 'Idi ekkada jarigindi? Daggara unna landmark cheppandi.';
      return replyWith(`${SAFETY_WARNING_TE} ${question}`, {
        incidentId: session.incidentId ? session.incidentId.toString() : null,
        safety: true,
      });
    }
  }

  async function safeGeocode(query) {
    try {
      const geo = await geocoder(query);
      if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) {
        return geo;
      }
    } catch {
      // Geocoder failures fall through to the nearby-landmark question.
    }
    return null;
  }

  function summaryText(type, facts) {
    const typeLabel = getTypeLabel(lang, type);
    const locationName =
      session.draft?.landmarkText || session.draft?.originalText || '';
    const answers = factsToAnswerList(type, facts, lang)
      .map((f) => `${f.question} ${f.answer}`)
      .join('; ');
    if (lang === 'te') {
      return `సమస్య: ${typeLabel}. ప్రదేశం: ${locationName}.${
        answers ? ` సమాధానాలు: ${answers}.` : ''
      }`;
    }
    return `Problem: ${typeLabel}. Location: ${locationName}.${
      answers ? ` Answers: ${answers}.` : ''
    }`;
  }

  function nextStepsText() {
    if (lang === 'te') {
      return 'మీ రిపోర్ట్ సంబంధిత శాఖ టీమ్ కోసం నమోదు చేయబడింది.';
    }
    return 'Your report is logged for the responsible department team.';
  }

  async function teamsTextForIncident(incidentId) {
    if (!incidentId) return '';
    const tickets = await Ticket.find({ incidentId }).lean();
    const names = [
      ...new Set(
        tickets.map((t) => getDepartment(t.department)?.name || t.department)
      ),
    ];
    if (!names.length) return '';
    if (lang === 'te') {
      return `రిపోర్ట్ ${names.join(', ')} టీమ్ కోసం నమోదు చేయబడింది.`;
    }
    return `Report logged for the ${names.join(', ')} team.`;
  }

  async function triageReply(context) {
    const dangerNow =
      hazardNow ||
      isLifeDanger(session.situation || {}) ||
      Boolean(session.triage?.danger);
    const advice = hazardNow
      ? URGENT_DANGER_WARNING[lang] || URGENT_DANGER_WARNING.tenglish
      : getSafetyAdvice(context.type, lang);

    let geminiText = '';
    try {
      const generated = await generateTriageReply({
        llmClient,
        history: history(),
        text,
        context: { ...context, lang, safetyAdvice: advice },
      });
      geminiText =
        typeof generated === 'string' ? generated : generated?.reply || '';
      if (generated && typeof generated === 'object' && generated.situation) {
        session.situation = mergeSituation(
          session.situation || emptySituation(),
          generated.situation
        );
        if (isLifeDanger(session.situation)) {
          if (session.triage?.stage || session.triage?.type) {
            session.triage.danger = true;
          }
          if (session.incidentId) {
            const inc = await Incident.findById(session.incidentId);
            if (inc) {
              inc.situation = session.situation;
              inc.priority = 'critical';
              inc.etaMinutes = getMockEtaMinutes('critical');
              await inc.save();
              await syncTicketsForIncident(inc);
            }
          }
        }
      }
    } catch (err) {
      console.error('Triage reply error, using fallback:', err.message);
    }

    if (!geminiText) {
      if (context.stage === 'confirm') {
        const ask =
          lang === 'te'
            ? 'ఇది సరైనదేనా? (అవును / కాదు)'
            : 'Idi correct ena? (Avunu / Ledu)';
        geminiText = `${context.summary} ${ask}`;
      } else if (context.stage === 'danger_summary') {
        geminiText = `${context.summary} ${context.nextSteps}`;
      } else if (context.stage === 'confirm_retry') {
        geminiText =
          lang === 'te'
            ? 'దయచేసి అవును లేదా కాదు చెప్పండి.'
            : 'Dayachesi avunu leda ledu cheppandi.';
      } else {
        const locationName = session.draft?.landmarkText
          ? `${session.draft.landmarkText} — `
          : '';
        geminiText = `${locationName}${context.nextQuestion || ''}`;
      }
    }

    const clean = (geminiText || '').trim();
    if (!clean) return advice;
    if (dangerNow) {
      return clean.startsWith(advice) ? clean : `${advice} ${clean}`;
    }
    if (clean.includes(advice)) return clean;
    return `${advice} ${clean}`;
  }

  async function persistTriageAnswers(incident, type, facts) {
    if (!incident) return;
    incident.triageAnswers = factsToAnswerList(type, facts, lang);
    await incident.save();
  }

  async function createIncidentFromDraft(type, facts, danger) {
    const draft = plainDraft(session.draft);
    const situation = mergeSituation(
      session.situation || emptySituation(),
      {}
    );
    session.situation = situation;
    const effectiveType =
      type && type !== 'other'
        ? type
        : primaryTypeFromSituation(situation, type || 'other');
    const lifeDanger = Boolean(
      danger || isLifeDanger(situation) || session.safetyWarned
    );
    let result;

    if (draft.source === 'geocoded') {
      result = await createOrMergeSituationIncident({
        type: effectiveType,
        geo: { lat: draft.lat, lng: draft.lng },
        landmarkText: draft.landmarkText,
        callerId,
        safetyWarned: lifeDanger,
        situation,
      });
    } else {
      const landmark = draft.landmarkId
        ? await Landmark.findById(draft.landmarkId)
        : null;
      if (!landmark) return null;
      result = await createOrMergeSituationIncident({
        type: effectiveType,
        landmark,
        callerId,
        safetyWarned: lifeDanger,
        situation,
      });
    }

    const { incident, merged } = result;
    if (!merged) {
      await createTicketsForIncident(incident);
    }
    await persistTriageAnswers(incident, type, facts);
    session.incidentId = incident._id;
    emitUpdate(incident._id);
    return { incident, merged, landmarkText: draft.landmarkText };
  }

  async function startTriage({ type, location, originalText, facts = {}, danger }) {
    const existing = plainTriage(session.triage);
    const mergedFacts = { ...(existing.facts || {}) };
    for (const [factId, answer] of Object.entries(facts)) {
      if (isValidFact(type, factId) && answer) {
        mergedFacts[factId] = String(answer);
      }
    }

    const dangerFlag = Boolean(
      danger || existing.danger || isDangerType(type) || hazardNow
    );

    session.triage = {
      ...emptyTriage(),
      type,
      facts: mergedFacts,
      danger: dangerFlag,
      stage: 'collecting',
    };

    const base = {
      ...EMPTY_DRAFT,
      type,
      landmarkText: location.landmarkText || '',
      source: location.source,
      awaiting: 'triage',
      originalText: originalText || text,
    };
    if (location.source === 'geocoded') {
      base.lat = location.lat;
      base.lng = location.lng;
    } else {
      base.landmarkId = location.landmarkId;
    }
    session.draft = base;

    return advanceTriage();
  }

  async function advanceTriage() {
    const triage = plainTriage(session.triage);
    const type = triage.type;
    const facts = triage.facts || {};
    const draft = plainDraft(session.draft);
    const locationKnown = Boolean(locationFromDraft(draft));

    if (isLifeDanger(session.situation || {})) {
      triage.danger = true;
    }

    if (triage.danger) {
      let incidentCreated = Boolean(session.incidentId);
      if (!session.incidentId && locationKnown) {
        const created = await createIncidentFromDraft(type, facts, true);
        incidentCreated = Boolean(created);
      }

      const next = nextUnknownFact(type, facts, triage.askedFacts);
      if (next) {
        triage.lastAskedFact = next.id;
        triage.askedFacts = [...triage.askedFacts, next.id];
        triage.questionCount = (triage.questionCount || 0) + 1;
        session.triage = triage;
        return triageReply({
          type,
          stage: 'question',
          nextQuestion: next.question[lang] || next.question.tenglish,
          danger: true,
          incidentCreated,
        });
      }

      const reply = await triageReply({
        type,
        stage: 'danger_summary',
        summary: summaryText(type, facts),
        nextSteps: `${nextStepsText()} ${await teamsTextForIncident(
          session.incidentId
        )}`.trim(),
        danger: true,
        incidentCreated,
      });
      resetTriage(session);
      clearDraft(session);
      return reply;
    }

    const goToConfirm = () => {
      triage.stage = 'confirming';
      session.triage = triage;
      session.draft = { ...draft, awaiting: 'summary_confirm' };
    };

    const next =
      triage.questionCount < MAX_NON_DANGER_QUESTIONS
        ? nextUnknownFact(type, facts, triage.askedFacts)
        : null;

    if (!next) {
      goToConfirm();
      return triageReply({
        type,
        stage: 'confirm',
        summary: summaryText(type, facts),
        danger: false,
      });
    }

    triage.lastAskedFact = next.id;
    triage.askedFacts = [...triage.askedFacts, next.id];
    triage.questionCount = (triage.questionCount || 0) + 1;
    session.triage = triage;
    return triageReply({
      type,
      stage: 'question',
      nextQuestion: next.question[lang] || next.question.tenglish,
      danger: false,
    });
  }

  // 2. Pending confirmation of a geocoded location
  if (session.draft?.type && session.draft?.awaiting === 'confirm') {
    const confirmation = classifyConfirmation(text);

    if (confirmation === 'yes') {
      const draft = plainDraft(session.draft);
      const triage = plainTriage(session.triage);
      const type = triage.type || draft.type;
      const location = locationFromDraft(draft);

      if (!location) {
        resetTriage(session);
        clearDraft(session);
        return replyWith(landmarkMissingReply(lang));
      }

      const reply = await startTriage({
        type,
        location,
        originalText: draft.originalText || text,
        facts: triage.facts || {},
        danger: triage.danger || isDangerType(type) || hazardNow,
      });
      return replyWith(reply, {
        incidentId: session.incidentId ? session.incidentId.toString() : null,
      });
    }

    if (confirmation === 'no') {
      resetTriage(session);
      clearDraft(session);
      return replyWith(deniedLandmarkReply(lang));
    }

    // Not a clear yes/no: let Gemini interpret it as a correction.
    const triage = plainTriage(session.triage);
    const existingType = triage.type || session.draft.type;
    const handleCreateIncident = async ({
      type,
      landmarkText,
      facts = [],
      situation = null,
    }) => {
      const reply = await handlePlaceForType(
        type,
        landmarkText,
        text,
        facts,
        situation
      );
      return { skipFollowUp: true, incidentId: null, reply };
    };

    let result;
    try {
      result = await runAgentTurn({
        text,
        messages: history(),
        llmClient,
        onCreateIncident: handleCreateIncident,
      });
    } catch (err) {
      console.error('Agent error, using deterministic fallback:', err.message);
      const match = await resolveLandmark(text);
      if (match.status === 'matched' && existingType) {
        const reply = await startTriage({
          type: existingType,
          location: {
            source: 'seeded',
            landmarkId: match.landmark._id,
            landmarkText: match.landmark.name,
          },
          originalText: text,
          facts: triage.facts || {},
          danger: triage.danger || isDangerType(existingType) || hazardNow,
        });
        result = { reply, incidentId: null, safety: false };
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
    const triage = plainTriage(session.triage);
    const type = triage.type || draft.type;

    const match = await resolveLandmark(text);
    if (match.status === 'matched') {
      const reply = await startTriage({
        type,
        location: {
          source: 'seeded',
          landmarkId: match.landmark._id,
          landmarkText: match.landmark.name,
        },
        originalText: draft.originalText || text,
        facts: triage.facts || {},
        danger: triage.danger || isDangerType(type) || hazardNow,
      });
      return replyWith(reply, {
        incidentId: session.incidentId ? session.incidentId.toString() : null,
      });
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
      session.triage = { ...triage, type };
      session.draft = {
        ...EMPTY_DRAFT,
        type,
        landmarkText: placeName,
        lat: geo.lat,
        lng: geo.lng,
        source: 'geocoded',
        awaiting: 'confirm',
        originalText: draft.originalText || text,
      };
      return replyWith(geocodedConfirmReply(lang, { placeName }));
    }

    // Both geocoding and the nearby-landmark reply failed: needs_review.
    const exactWords = draft.originalText || draft.landmarkText || text;
    const dangerFlag = Boolean(triage.danger || isDangerType(type) || hazardNow);
    const { incident } = await createNeedsReviewIncident({
      type,
      landmarkText: exactWords,
      callerId,
      safetyWarned: dangerFlag || session.safetyWarned,
      situation: session.situation,
    });
    await createTicketsForIncident(incident);
    await persistTriageAnswers(incident, type, triage.facts || {});
    session.incidentId = incident._id;
    emitUpdate(incident._id);
    resetTriage(session);
    clearDraft(session);
    const reply = needsReviewCreatedReply(lang, {
      landmarkText: exactWords,
      etaMinutes: incident.etaMinutes,
    });
    return replyWith(reply, { incidentId: incident._id });
  }

  // 4. Active triage: caller is answering the last asked triage question
  if (
    session.triage?.stage === 'collecting' &&
    session.triage?.type &&
    session.draft?.awaiting === 'triage'
  ) {
    const triage = plainTriage(session.triage);
    const facts = { ...triage.facts };

    if (triage.lastAskedFact && facts[triage.lastAskedFact] === undefined) {
      facts[triage.lastAskedFact] = text;
      session.situation = applyFactAnswerToSituation(
        session.situation || emptySituation(),
        triage.lastAskedFact,
        text
      );
    }
    triage.facts = facts;
    if (hazardNow || isLifeDanger(session.situation || {})) {
      triage.danger = true;
    }
    session.triage = triage;

    if (session.incidentId) {
      const inc = await Incident.findById(session.incidentId);
      if (inc) {
        inc.situation = session.situation;
        if (triage.danger) {
          inc.priority = 'critical';
          inc.etaMinutes = getMockEtaMinutes('critical');
        }
        await inc.save();
        await syncTicketsForIncident(inc);
        await persistTriageAnswers(inc, triage.type, facts);
      }
    }

    const reply = await advanceTriage();
    return replyWith(reply, {
      incidentId: session.incidentId ? session.incidentId.toString() : null,
    });
  }

  // 5. Final summary confirmation for non-danger triage
  if (
    session.triage?.stage === 'confirming' &&
    session.draft?.awaiting === 'summary_confirm'
  ) {
    const confirmation = classifyConfirmation(text);
    const triage = plainTriage(session.triage);

    if (confirmation === 'yes') {
      const created = await createIncidentFromDraft(
        triage.type,
        triage.facts || {},
        false
      );
      if (!created) {
        resetTriage(session);
        clearDraft(session);
        return replyWith(landmarkMissingReply(lang));
      }
      resetTriage(session);
      clearDraft(session);

      const reply = created.merged
        ? mergedReply(lang, {
            landmarkName: created.landmarkText,
            type: triage.type,
            households: created.incident.households,
            etaMinutes: created.incident.etaMinutes,
          })
        : createdReply(lang, {
            landmarkName: created.landmarkText,
            type: triage.type,
            etaMinutes: created.incident.etaMinutes,
          });
      const teams = await teamsTextForIncident(created.incident._id);
      return replyWith(`${reply} ${nextStepsText()} ${teams}`.trim(), {
        incidentId: created.incident._id,
      });
    }

    if (confirmation === 'no') {
      resetTriage(session);
      clearDraft(session);
      return replyWith(deniedLandmarkReply(lang));
    }

    // Not a clear yes/no: let Gemini interpret it as a correction.
    const existingType = triage.type;
    const handleCreateIncident = async ({
      type,
      landmarkText,
      facts = [],
      situation = null,
    }) => {
      const reply = await handlePlaceForType(
        type,
        landmarkText,
        text,
        facts,
        situation
      );
      return { skipFollowUp: true, incidentId: null, reply };
    };

    let result;
    try {
      result = await runAgentTurn({
        text,
        messages: history(),
        llmClient,
        onCreateIncident: handleCreateIncident,
      });
    } catch (err) {
      console.error('Agent error, using deterministic fallback:', err.message);
      const match = await resolveLandmark(text);
      if (match.status === 'matched' && existingType) {
        const reply = await startTriage({
          type: existingType,
          location: {
            source: 'seeded',
            landmarkId: match.landmark._id,
            landmarkText: match.landmark.name,
          },
          originalText: text,
          facts: triage.facts || {},
          danger: isDangerType(existingType) || hazardNow,
        });
        result = { reply, incidentId: null, safety: false };
      } else {
        const reply = await triageReply({
          type: existingType,
          stage: 'confirm_retry',
          summary: summaryText(existingType, triage.facts || {}),
          danger: false,
        });
        result = { reply, incidentId: null, safety: false };
      }
    }

    return replyWith(result.reply, {
      incidentId: session.incidentId ? session.incidentId.toString() : null,
    });
  }

  // Shared place resolution for a known type (seeded -> geocode -> nearby)
  async function handlePlaceForType(
    type,
    landmarkText,
    originalText,
    facts = [],
    situation = null
  ) {
    const factObj = {};
    for (const item of facts) {
      if (isValidFact(type, item.fact)) {
        factObj[item.fact] = item.answer;
      }
    }
    const priorDanger = Boolean(plainTriage(session.triage).danger);
    const incomingSituation = situation
      ? mergeSituation(emptySituation(), situation)
      : deriveSituationFromLegacy(type, factObj);
    session.situation = mergeSituation(
      session.situation || emptySituation(),
      incomingSituation
    );
    const effectiveType =
      type && type !== 'other'
        ? type
        : primaryTypeFromSituation(session.situation, type || 'other');
    const lifeDanger = isLifeDanger(session.situation);
    const dangerFlag = Boolean(
      priorDanger || lifeDanger || isDangerType(effectiveType) || hazardNow
    );

    let match = await resolveLandmark(landmarkText);
    if (match.status === 'none' && originalText && originalText !== landmarkText) {
      match = await resolveLandmark(originalText);
    }

    if (match.status === 'matched') {
      return startTriage({
        type: effectiveType,
        location: {
          source: 'seeded',
          landmarkId: match.landmark._id,
          landmarkText: match.landmark.name,
        },
        originalText,
        facts: factObj,
        danger: dangerFlag,
      });
    }

    if (match.status === 'ambiguous') {
      resetTriage(session);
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
      session.triage = {
        ...emptyTriage(),
        type: effectiveType,
        facts: factObj,
        danger: dangerFlag,
      };
      session.draft = {
        ...EMPTY_DRAFT,
        type: effectiveType,
        landmarkText: placeName,
        lat: geo.lat,
        lng: geo.lng,
        source: 'geocoded',
        awaiting: 'confirm',
        originalText,
      };
      return geocodedConfirmReply(lang, { placeName });
    }

    session.triage = {
      ...emptyTriage(),
      type: effectiveType,
      facts: factObj,
      danger: dangerFlag,
    };
    session.draft = {
      ...EMPTY_DRAFT,
      type: effectiveType,
      landmarkId: null,
      landmarkText,
      source: null,
      awaiting: 'nearby',
      nearbyAsked: true,
      originalText,
    };
    return askNearbyLandmarkReply(lang);
  }

  // 6. Normal agent turn: extract type, location and any stated facts
  const handleCreateIncident = async ({
    type,
    landmarkText,
    facts = [],
    situation = null,
  }) => {
    const reply = await handlePlaceForType(
      type,
      landmarkText,
      text,
      facts,
      situation
    );
    return { skipFollowUp: true, incidentId: null, reply };
  };

  let result;
  try {
    result = await runAgentTurn({
      text,
      messages: history(),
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
        text,
        []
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

  const responseIncidentId =
    result.incidentId ||
    (session.incidentId ? session.incidentId.toString() : null);
  return replyWith(result.reply, {
    incidentId: responseIncidentId,
    safety: Boolean(result.safety) || firstHazardTurn,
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
