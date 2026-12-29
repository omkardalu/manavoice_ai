export const SITUATION_FIELDS = [
  'liveWire',
  'electricityNearWater',
  'fallenPole',
  'fallenTree',
  'pipeBurst',
  'flooding',
  'blockedDrain',
  'powerOut',
  'sparking',
  'fire',
  'gasLeak',
  'canalBreach',
  'roadDamage',
  'garbage',
  'deadAnimal',
  'injured',
  'trapped',
];

export const ELECTRICAL_FIELDS = [
  'liveWire',
  'fallenPole',
  'electricityNearWater',
  'sparking',
];

export const HAZARD_FIELDS = [
  'liveWire',
  'electricityNearWater',
  'fallenPole',
  'fallenTree',
  'pipeBurst',
  'flooding',
  'blockedDrain',
  'powerOut',
  'sparking',
  'fire',
  'gasLeak',
  'canalBreach',
  'roadDamage',
  'garbage',
  'deadAnimal',
];

const ALLOWED_VALUES = new Set(['yes', 'no', 'unknown']);

export function emptySituation() {
  const situation = { notes: '', location: '' };
  for (const field of SITUATION_FIELDS) {
    situation[field] = 'unknown';
  }
  return situation;
}

export function validateSituation(input) {
  if (input === undefined || input === null) {
    return { ok: true, value: null };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'situation must be an object.' };
  }

  const value = emptySituation();
  for (const field of SITUATION_FIELDS) {
    if (input[field] === undefined) continue;
    const raw = String(input[field]).toLowerCase();
    if (!ALLOWED_VALUES.has(raw)) {
      return {
        ok: false,
        error: `situation.${field} must be yes, no or unknown.`,
      };
    }
    value[field] = raw;
  }

  if (input.notes !== undefined) {
    if (typeof input.notes !== 'string' || input.notes.length > 500) {
      return { ok: false, error: 'situation.notes must be a short string.' };
    }
    value.notes = input.notes.trim();
  }
  if (input.location !== undefined) {
    if (typeof input.location !== 'string' || input.location.length > 200) {
      return { ok: false, error: 'situation.location must be a short string.' };
    }
    value.location = input.location.trim();
  }

  return { ok: true, value };
}

export function mergeSituation(base = {}, update = {}) {
  const merged = { ...emptySituation(), ...(base || {}) };
  for (const field of SITUATION_FIELDS) {
    const incoming = update?.[field];
    if (incoming === 'yes' || incoming === 'no') {
      merged[field] = incoming;
    } else if (incoming === 'unknown' && merged[field] !== 'yes' && merged[field] !== 'no') {
      merged[field] = 'unknown';
    }
  }
  if (update?.notes) merged.notes = update.notes;
  if (update?.location) merged.location = update.location;
  return merged;
}

// Unknown electrical danger counts as yes.
export function effectiveSituation(situation = {}) {
  const eff = { ...emptySituation(), ...(situation || {}) };
  for (const field of ELECTRICAL_FIELDS) {
    if (eff[field] !== 'no') {
      eff[field] = 'yes';
    }
  }
  return eff;
}

export function isElectricalDanger(effective) {
  return ELECTRICAL_FIELDS.some((field) => effective[field] === 'yes');
}

export function isLifeDanger(situation = {}) {
  const eff = effectiveSituation(situation);
  return (
    isElectricalDanger(eff) ||
    eff.fire === 'yes' ||
    eff.gasLeak === 'yes' ||
    eff.trapped === 'yes' ||
    eff.injured === 'yes' ||
    eff.canalBreach === 'yes'
  );
}

export function hazardSet(effective) {
  return new Set(
    HAZARD_FIELDS.filter((field) => effective[field] === 'yes')
  );
}

export function situationsOverlap(a, b) {
  const setA = hazardSet(effectiveSituation(a));
  const setB = hazardSet(effectiveSituation(b));
  for (const hazard of setA) {
    if (setB.has(hazard)) return true;
  }
  return false;
}

// Map a short answer like "ledu", "avunu", "no, still there" to yes/no/unknown.
const NO_PATTERN = /\b(no|ledu|ledhu|kaadu|kaadhu|kadu|not|nahi|nahin|లేదు|కాదు)\b|లేదు|కాదు/i;
const YES_PATTERN = /\b(yes|avunu|avuna|haan|ok|sare|sari|vachindi|ayyindi|undi|unnaru|avutunnaya)\b|అవును|సరే|ఉంది|ఉన్నారు/i;

export function answerToYesNo(text) {
  const value = String(text || '').trim();
  if (!value) return 'unknown';
  if (NO_PATTERN.test(value)) return 'no';
  if (YES_PATTERN.test(value)) return 'yes';
  return 'unknown';
}

// Derive a structured situation from legacy incident types/facts so older
// callers and tests keep working while the new record is the source of truth.
export function deriveSituationFromLegacy(type, facts = {}) {
  const s = emptySituation();
  for (const field of ELECTRICAL_FIELDS) s[field] = 'no';

  if (type === 'live_wire_water') {
    s.liveWire = 'yes';
    s.electricityNearWater = 'yes';
    if (facts.anyone_hurt !== undefined) s.injured = answerToYesNo(facts.anyone_hurt);
    if (facts.water_touching_wire !== undefined) {
      s.electricityNearWater = answerToYesNo(facts.water_touching_wire);
    }
  } else if (type === 'fallen_pole') {
    s.fallenPole = 'yes';
    if (facts.wires_down_sparking !== undefined) {
      s.sparking = answerToYesNo(facts.wires_down_sparking);
    }
    if (facts.road_blocked !== undefined) {
      s.roadDamage = answerToYesNo(facts.road_blocked);
    }
    if (facts.anyone_trapped !== undefined) {
      s.trapped = answerToYesNo(facts.anyone_trapped);
    }
  } else if (type === 'power_outage') {
    s.powerOut = 'yes';
    if (facts.sparks_or_smell !== undefined) {
      s.sparking = answerToYesNo(facts.sparks_or_smell);
    }
  } else if (type === 'water_leak') {
    s.pipeBurst = 'yes';
    if (facts.near_pole_or_wire !== undefined) {
      s.electricityNearWater = answerToYesNo(facts.near_pole_or_wire);
    }
    if (facts.how_much !== undefined) {
      const text = String(facts.how_much).toLowerCase();
      if (/flood|ekkuva|heavy|chala|street|road/.test(text)) s.flooding = 'yes';
    }
  } else if (type === 'blocked_drain') {
    s.blockedDrain = 'yes';
    if (facts.water_entering_homes !== undefined) {
      s.flooding = answerToYesNo(facts.water_entering_homes);
    }
    if (facts.near_electricity !== undefined) {
      s.electricityNearWater = answerToYesNo(facts.near_electricity);
    }
  } else if (type === 'gas_leak') {
    s.gasLeak = 'yes';
  } else if (type === 'fire') {
    s.fire = 'yes';
  } else if (type === 'fallen_tree') {
    s.fallenTree = 'yes';
  } else if (type === 'flooding') {
    s.flooding = 'yes';
  } else if (type === 'canal_breach') {
    s.canalBreach = 'yes';
  } else if (type === 'road_damage') {
    s.roadDamage = 'yes';
  } else if (type === 'garbage') {
    s.garbage = 'yes';
  } else if (type === 'dead_animal') {
    s.deadAnimal = 'yes';
  }

  return s;
}

export function primaryTypeFromSituation(situation = {}, fallbackType = 'other') {
  const eff = effectiveSituation(situation);
  if (eff.gasLeak === 'yes') return 'gas_leak';
  if (eff.fire === 'yes') return 'fire';
  if (eff.canalBreach === 'yes') return 'canal_breach';
  if (eff.liveWire === 'yes' || eff.electricityNearWater === 'yes') return 'live_wire_water';
  if (eff.fallenPole === 'yes') return 'fallen_pole';
  if (eff.fallenTree === 'yes') return 'fallen_tree';
  if (eff.flooding === 'yes') return 'flooding';
  if (eff.blockedDrain === 'yes') return 'blocked_drain';
  if (eff.pipeBurst === 'yes') return 'water_leak';
  if (eff.sparking === 'yes' || eff.powerOut === 'yes') return 'power_outage';
  if (eff.roadDamage === 'yes') return 'road_damage';
  if (eff.garbage === 'yes') return 'garbage';
  if (eff.deadAnimal === 'yes') return 'dead_animal';
  return fallbackType || 'other';
}

// Update a situation from the answer to a triage question.
export function applyFactAnswerToSituation(situation, factId, answerText) {
  const s = { ...emptySituation(), ...(situation || {}) };
  const yesNo = answerToYesNo(answerText);

  if (typeof factId === 'string' && factId.startsWith('situation_')) {
    const field = factId.slice('situation_'.length);
    if (SITUATION_FIELDS.includes(field) && yesNo !== 'unknown') {
      s[field] = yesNo;
    }
    if (answerText) {
      s.notes = `${s.notes ? `${s.notes} | ` : ''}${String(answerText).slice(0, 200)}`;
    }
    return s;
  }

  const mapping = {
    anyone_hurt: 'injured',
    water_touching_wire: 'electricityNearWater',
    wires_down_sparking: 'sparking',
    road_blocked: 'roadDamage',
    anyone_trapped: 'trapped',
    sparks_or_smell: 'sparking',
    near_pole_or_wire: 'electricityNearWater',
    water_entering_homes: 'flooding',
    near_electricity: 'electricityNearWater',
    near_wires: 'electricityNearWater',
    anyone_evacuated: 'trapped',
    anyone_injured: 'injured',
    near_electrical: 'electricityNearWater',
    near_water: 'canalBreach',
    road_blocked_by_animal: 'roadDamage',
  };

  const field = mapping[factId];
  if (field && yesNo !== 'unknown') {
    s[field] = yesNo;
  }
  if (answerText) {
    s.notes = `${s.notes ? `${s.notes} | ` : ''}${String(answerText).slice(0, 200)}`;
  }
  return s;
}
