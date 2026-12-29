import { Landmark } from '../models/Landmark.js';

const FILLER_WORDS = new Set([
  'pakkana',
  'daggara',
  'daggarlo',
  'near',
  'opp',
  'opposite',
  'beside',
  'lo',
  'at',
  'from',
  'in',
  'the',
  'area',
  'పక్కన',
  'దగ్గర',
  'లో',
]);

export function normalizeText(raw) {
  if (typeof raw !== 'string') {
    return '';
  }

  const cleaned = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\u0C00-\u0C7F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  const tokens = cleaned
    .split(' ')
    .filter((token) => token && !FILLER_WORDS.has(token));

  return tokens.join(' ');
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsPhrase(haystack, phrase) {
  if (!haystack || !phrase) return false;
  if (haystack === phrase) return true;
  const escaped = escapeRegex(phrase);
  const regex = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
  return regex.test(haystack);
}

export async function resolveLandmark(text, { landmarks } = {}) {
  const query = normalizeText(text);
  if (!query) {
    return { status: 'none', matches: [] };
  }

  const allLandmarks = landmarks || (await Landmark.find({}).lean());
  if (!allLandmarks.length) {
    return { status: 'none', matches: [] };
  }

  const exactMatches = [];
  const phraseMatches = [];

  for (const lm of allLandmarks) {
    const candidates = [lm.name, ...(lm.aliases || [])]
      .map(normalizeText)
      .filter(Boolean);

    if (candidates.some((c) => c === query)) {
      exactMatches.push(lm);
      continue;
    }

    let bestScore = 0;
    for (const c of candidates) {
      if (containsPhrase(query, c) && c.length > bestScore) {
        bestScore = c.length;
      }
    }

    if (bestScore > 0) {
      phraseMatches.push({ landmark: lm, score: bestScore });
    }
  }

  if (exactMatches.length === 1) {
    return { status: 'matched', landmark: exactMatches[0] };
  }
  if (exactMatches.length > 1) {
    return { status: 'ambiguous', matches: exactMatches };
  }

  if (phraseMatches.length > 0) {
    const maxScore = Math.max(...phraseMatches.map((m) => m.score));
    const best = phraseMatches
      .filter((m) => m.score === maxScore)
      .map((m) => m.landmark);

    if (best.length === 1) {
      return { status: 'matched', landmark: best[0] };
    }
    return { status: 'ambiguous', matches: best };
  }

  // Check if query is a partial phrase inside multiple or single landmark names/aliases
  const reverseMatches = allLandmarks.filter((lm) => {
    const candidates = [lm.name, ...(lm.aliases || [])]
      .map(normalizeText)
      .filter(Boolean);
    return candidates.some((c) => containsPhrase(c, query));
  });

  if (reverseMatches.length === 1) {
    return { status: 'matched', landmark: reverseMatches[0] };
  }
  if (reverseMatches.length > 1) {
    return { status: 'ambiguous', matches: reverseMatches };
  }

  return { status: 'none', matches: [] };
}
