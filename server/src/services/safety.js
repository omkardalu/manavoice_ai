export const SAFETY_WARNING_TE =
  'ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి. షాక్ తగిలిన వారిని ముట్టుకోకండి. వెంటనే 112కి కాల్ చేయండి.';

export const SAFETY_WARNING_TENGLISH =
  'Pramadam! Aa wire, sthambham, neetiki dooranga undandi. Shock tagilina vaarini muttukokandi. Venthane 112 ki call cheyandi.';

const ENGLISH_DIRECT_PATTERNS = [
  /\bspark(?:s|ing)?\b/i,
  /\blive\s+wire\b/i,
  /\bcurrent\s+wire\b/i,
  /\bshock\b/i,
  /\bfire\b/i,
  /\bnippu\b/i,
];

const TELUGU_DIRECT_TERMS = ['స్పార్క్', 'కరెంట్ తీగ', 'షాక్', 'మంట'];

const POLE_OR_WIRE_ENGLISH = /\b(?:pole|wire)s?\b/i;
const WATER_ENGLISH = /\b(?:water|neellu|neelu)\b/i;

const POLE_OR_WIRE_TELUGU = ['స్తంభం', 'తీగ', 'వైర్'];
const WATER_TELUGU = ['నీరు', 'నీళ్ల', 'నీళ్ళ', 'నీటి'];

export function detectHazard(text) {
  if (typeof text !== 'string') {
    return false;
  }

  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return false;
  }

  if (ENGLISH_DIRECT_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return true;
  }

  if (TELUGU_DIRECT_TERMS.some((term) => normalized.includes(term))) {
    return true;
  }

  const hasPoleOrWire =
    POLE_OR_WIRE_ENGLISH.test(normalized) ||
    POLE_OR_WIRE_TELUGU.some((term) => normalized.includes(term));

  const hasWater =
    WATER_ENGLISH.test(normalized) ||
    WATER_TELUGU.some((term) => normalized.includes(term));

  return hasPoleOrWire && hasWater;
}
