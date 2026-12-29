import { emptySituation } from './situation.js';

export function emptyMemory() {
  return {
    active: false,
    situation: emptySituation(),
    location: {
      landmarkId: null,
      landmarkText: '',
      lat: null,
      lng: null,
      source: null,
      originalText: '',
    },
    incidentId: null,
    askedQuestions: [],
    warningsGiven: [],
    summary: '',
  };
}

export function addWarning(memory, key) {
  const current = memory || emptyMemory();
  const warnings = Array.isArray(current.warningsGiven)
    ? [...current.warningsGiven]
    : [];
  if (key && !warnings.includes(key)) {
    warnings.push(key);
  }
  return warnings;
}

export function buildMemory({
  previous,
  situation,
  draft,
  triage,
  incidentId,
  lastUserText,
}) {
  const prev = previous || emptyMemory();
  const active = Boolean(triage?.stage || triage?.type || draft?.awaiting);
  const summarySource =
    (situation?.notes || '').trim() || (lastUserText || '').trim();
  return {
    active,
    situation: situation || emptySituation(),
    location: {
      landmarkId: draft?.landmarkId || null,
      landmarkText: draft?.landmarkText || '',
      lat: draft?.lat ?? null,
      lng: draft?.lng ?? null,
      source: draft?.source || null,
      originalText: draft?.originalText || '',
    },
    incidentId: incidentId || null,
    askedQuestions: Array.isArray(triage?.askedFacts)
      ? [...triage.askedFacts]
      : [],
    warningsGiven: Array.isArray(prev.warningsGiven)
      ? [...prev.warningsGiven]
      : [],
    summary: summarySource.slice(0, 300),
  };
}

export function memoryPromptText(memory, extra = {}) {
  const m = memory || emptyMemory();
  return JSON.stringify({
    complaintActive: m.active,
    situation: m.situation,
    location: {
      landmarkText: m.location?.landmarkText || '',
      source: m.location?.source || null,
      lat: m.location?.lat ?? null,
      lng: m.location?.lng ?? null,
      originalText: m.location?.originalText || '',
    },
    incidentId: m.incidentId ? String(m.incidentId) : null,
    questionsAlreadyAsked: m.askedQuestions || [],
    warningsAlreadyGiven: m.warningsGiven || [],
    summaryInCallerWords: m.summary || '',
    ...extra,
  });
}
