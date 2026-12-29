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
import { SAFETY_WARNING_TENGLISH, detectHazard, SAFETY_WARNING_TE } from '../services/safety.js';
import {
  addWarning,
  buildMemory,
  emptyMemory,
  memoryPromptText,
} from '../services/memory.js';
import {
  FACT_TO_SITUATION_FIELD,
  MAX_NON_DANGER_QUESTIONS,
  SITUATION_FIELD_PRIORITY,
  SITUATION_FIELD_QUESTIONS,
  TRIAGE_FACTS,
  detectDanger,
  factsToAnswerList,
  getSafetyAdvice,
  isDangerType,
  isNegativeInjury,
  isValidFact,
  nextUnknownFact,
  situationFactId,
  stripWarningSentences,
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
  session.memory = session.memory || emptyMemory();

  function recordWarning(key) {
    session.memory = {
      ...emptyMemory(),
      ...(session.memory || {}),
      warningsGiven: addWarning(session.memory, key),
    };
  }

  function syncMemory(lastUserText) {
    session.memory = buildMemory({
      previous: session.memory,
      situation: session.situation,
      draft: plainDraft(session.draft),
      triage: plainTriage(session.triage),
      incidentId: session.incidentId,
      lastUserText,
    });
  }

  function resetComplaint() {
    resetTriage(session);
    clearDraft(session);
    session.situation = emptySituation();
    session.memory = emptyMemory();
    session.safetyWarned = false;
    session.warningGiven = false;
    session.warningText = null;
    session.incidentId = null;
  }

  function finishComplaintReset() {
    const keepIncidentId = session.incidentId;
    resetTriage(session);
    clearDraft(session);
    session.situation = emptySituation();
    session.safetyWarned = false;
    session.warningGiven = false;
    session.warningText = null;
    session.memory = { ...emptyMemory(), incidentId: keepIncidentId };
  }

  async function buildMemoryForPrompt() {
    let incidentExtra = {};
    if (session.incidentId) {
      const incident = await Incident.findById(session.incidentId)
        .select('status etaMinutes landmarkText')
        .lean();
      if (incident) {
        incidentExtra = {
          incidentStatus: incident.status,
          etaMinutes: incident.etaMinutes,
          incidentLandmark: incident.landmarkText,
        };
      }
    }
    return memoryPromptText(session.memory, incidentExtra);
  }

  function detectCallerQuestion(value) {
    const raw = String(value || '');
    if (/[?？]/.test(raw)) return true;
    return (
      /\b(when|eppudu|entha\s*sepu|how\s*long|status|who|evaru|what\s*happens|how\s*many\s*(minutes|hours))\b/i.test(
        raw
      ) || /ఎప్పుడు|ఎంత\s*సేపు|ఎవరు|ఏమవుతుంది|స్థితి/.test(raw)
    );
  }

  async function storedAnswerForQuestion() {
    if (session.incidentId) {
      const incident = await Incident.findById(session.incidentId).lean();
      if (incident) {
        if (lang === 'te') {
          return `మీ రిపోర్ట్ స్థితి: ${incident.status}. అంచనా సమయం (మాక్): ${incident.etaMinutes} నిమిషాలు.`;
        }
        return `Mee report status: ${incident.status}. Mock ETA: ${incident.etaMinutes} min.`;
      }
    }
    if (lang === 'te') {
      return 'ఇంకా రిపోర్ట్ నమోదు కాలేదు. టికెట్ తయారైన తర్వాత సమయం చెబుతాను.';
    }
    return 'Inka report register kaledu. Ticket create ayinaka time cheptanu.';
  }

  function buildUnknownFacts(type, facts = {}, askedFacts = [], options = {}) {
    const { includeSituation = true, limit = Infinity } = options;
    const candidates = [];
    for (const item of TRIAGE_FACTS[type] || []) {
      if (facts[item.id] === undefined && !askedFacts.includes(item.id)) {
        candidates.push({ id: item.id, question: item.question });
      }
    }
    if (includeSituation) {
      for (const field of SITUATION_FIELD_PRIORITY) {
        const id = situationFactId(field);
        if (
          (session.situation || {})[field] === 'unknown' &&
          !askedFacts.includes(id) &&
          !candidates.some((c) => c.id === id)
        ) {
          const question = SITUATION_FIELD_QUESTIONS[field];
          if (question) {
            candidates.push({ id, question });
          }
        }
      }
    }
    return candidates.slice(0, limit);
  }

  // Injury fact: "evariki gayam kaledu" sets injured = no and is not danger.
  if (isNegativeInjury(text)) {
    session.situation = mergeSituation(session.situation || emptySituation(), {
      injured: 'no',
    });
  }

  const hazardNow = detectHazard(text) || detectDanger(text);
  const dangerAlreadyEstablished = Boolean(
    isLifeDanger(session.situation || {}) && (session.triage?.danger || session.safetyWarned)
  );
  const newDanger = hazardNow && !dangerAlreadyEstablished;
  const firstHazard = hazardNow && !session.safetyWarned;

  if (newDanger) {
    // A new danger gives the warning again and raises priority.
    session.memory = {
      ...emptyMemory(),
      ...(session.memory || {}),
      warningsGiven: addWarning(session.memory, 'urgent_danger'),
    };
    session.warningGiven = true;
    session.warningText =
      lang === 'te' ? SAFETY_WARNING_TE : SAFETY_WARNING_TENGLISH;
  }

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
    let finalReply = reply;
    if (session.warningGiven && session.warningText) {
      const hasWarning = reply.includes(session.warningText);
      finalReply = hasWarning
        ? reply
        : reply
          ? `${session.warningText} ${reply}`
          : session.warningText;
      session.warningGiven = false;
    }
    session.messages.push({ role: 'user', text });
    session.messages.push({ role: 'assistant', text: finalReply });
    if (incidentId) {
      session.incidentId = incidentId;
    }
    syncMemory(text);
    await session.save();
    return {
      reply: finalReply,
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
      session.warningGiven = true;
      session.warningText = SAFETY_WARNING_TE;
      const question =
        lang === 'te'
          ? 'ఇది ఎక్కడ జరిగింది? దగ్గరలో ఉన్న ల్యాండ్‌మార్క్ చెప్పండి.'
          : 'Idi ekkada jarigindi? Daggara unna landmark cheppandi.';
      return replyWith(question, {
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
    const adviceKey =
      newDanger || isDangerType(context.type)
        ? 'urgent_danger'
        : context.type || 'general';
    const alreadyGiven = (session.memory?.warningsGiven || []).includes(adviceKey);
    if (!session.warningGiven && !alreadyGiven) {
      session.warningGiven = true;
      session.warningText = newDanger
        ? lang === 'te'
          ? SAFETY_WARNING_TE
          : SAFETY_WARNING_TENGLISH
        : getSafetyAdvice(context.type, lang);
    }
    recordWarning(adviceKey);

    let geminiText = '';
    let nextFact = null;
    try {
      const memoryText = await buildMemoryForPrompt();
      const generated = await generateTriageReply({
        llmClient,
        history: history(),
        text,
        memoryText,
        context: { ...context, lang },
      });
      geminiText =
        typeof generated === 'string' ? generated : generated?.reply || '';
      if (generated && typeof generated === 'object') {
        if (generated.nextFact) nextFact = generated.nextFact;
        if (generated.situation) {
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
        const fallbackQ =
          context.fallbackQuestion || context.nextQuestion || '';
        geminiText = `${locationName}${fallbackQ}`;
      }
    }

    const clean = stripWarningSentences(geminiText || '');
    const reply = clean || (context.fallbackQuestion || '').trim() || '';
    return { reply, nextFact };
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

    const askQuestion = async ({ danger, incidentCreated }) => {
      const remainingBudget = Math.max(
        0,
        MAX_NON_DANGER_QUESTIONS - (triage.questionCount || 0)
      );
      const candidates = buildUnknownFacts(type, facts, triage.askedFacts, {
        includeSituation: !danger,
        limit: danger ? Infinity : remainingBudget,
      });
      if (!candidates.length) return null;
      const fallback = candidates[0];
      const result = await triageReply({
        type,
        stage: 'question',
        unknownFacts: candidates,
        fallbackQuestion: fallback.question[lang] || fallback.question.tenglish,
        danger,
        incidentCreated,
      });
      if (session.triage?.danger) triage.danger = true;
      const chosen =
        (result.nextFact && candidates.find((c) => c.id === result.nextFact)) ||
        fallback;
      triage.lastAskedFact = chosen.id;
      triage.askedFacts = [...triage.askedFacts, chosen.id];
      triage.questionCount = (triage.questionCount || 0) + 1;
      session.triage = triage;
      return result.reply;
    };

    if (triage.danger) {
      let incidentCreated = Boolean(session.incidentId);
      if (!session.incidentId && locationKnown) {
        const created = await createIncidentFromDraft(type, facts, true);
        incidentCreated = Boolean(created);
      }

      const asked = await askQuestion({ danger: true, incidentCreated });
      if (asked) return asked;

      const result = await triageReply({
        type,
        stage: 'danger_summary',
        summary: summaryText(type, facts),
        nextSteps: `${nextStepsText()} ${await teamsTextForIncident(
          session.incidentId
        )}`.trim(),
        danger: true,
        incidentCreated,
      });
      finishComplaintReset();
      return result.reply;
    }

    const goToConfirm = () => {
      triage.stage = 'confirming';
      session.triage = triage;
      session.draft = { ...draft, awaiting: 'summary_confirm' };
    };

    if (triage.questionCount < MAX_NON_DANGER_QUESTIONS) {
      const asked = await askQuestion({
        danger: false,
        incidentCreated: Boolean(session.incidentId),
      });
      if (asked) return asked;
    }

    goToConfirm();
    const result = await triageReply({
      type,
      stage: 'confirm',
      summary: summaryText(type, facts),
      danger: false,
    });
    return result.reply;
  }

  async function isDifferentComplaint(value) {
    const matched = await resolveLandmark(value);
    const draft = plainDraft(session.draft);
    const triage = plainTriage(session.triage);
    if (
      matched.status === 'matched' &&
      draft.landmarkId &&
      String(matched.landmark._id) !== String(draft.landmarkId)
    ) {
      return true;
    }
    const fbType = classifyIncidentTypeFallback(value);
    if (fbType && triage.type && fbType !== triage.type && fbType !== 'other') {
      return true;
    }
    return false;
  }

  if (session.triage?.stage || session.draft?.awaiting) {
    if (await isDifferentComplaint(text)) {
      resetComplaint();
    }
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
        resetComplaint();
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
      resetComplaint();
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
        memoryText: await buildMemoryForPrompt(),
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
    finishComplaintReset();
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
    const callerQuestion = detectCallerQuestion(text);
    let storedPrefix = '';

    if (callerQuestion) {
      storedPrefix = await storedAnswerForQuestion();
    } else if (triage.lastAskedFact) {
      // Always record the latest answer so corrections replace the old value.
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

    if (session.incidentId && !callerQuestion) {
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
    return replyWith(storedPrefix ? `${storedPrefix} ${reply}` : reply, {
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
        resetComplaint();
        return replyWith(landmarkMissingReply(lang));
      }
      finishComplaintReset();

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
      resetComplaint();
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
        memoryText: await buildMemoryForPrompt(),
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
        const resultReply = await triageReply({
          type: existingType,
          stage: 'confirm_retry',
          summary: summaryText(existingType, triage.facts || {}),
          danger: false,
        });
        result = { reply: resultReply.reply, incidentId: null, safety: false };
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
    // A fresh report starts a fresh complaint (new incident reference).
    session.incidentId = null;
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
      resetComplaint();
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

  // Answer a standalone caller question from stored incident data first.
  if (
    !session.triage?.stage &&
    !session.draft?.awaiting &&
    detectCallerQuestion(text) &&
    session.incidentId
  ) {
    const stored = await storedAnswerForQuestion();
    return replyWith(stored);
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
      memoryText: await buildMemoryForPrompt(),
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
