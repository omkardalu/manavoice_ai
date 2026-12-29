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

const ENGLISH_SUFFIXES = [
  'daggaraki',
  'daggara',
  'deggara',
  'pakkana',
  'nunchi',
  'lone',
  'loki',
  'lo',
  'ki',
  'ku',
];

const TELUGU_SUFFIXES = [
  'లోని',
  'లోకి',
  'నుండి',
  'దగ్గర',
  'పక్కన',
  'వద్ద',
  'లో',
  'కి',
  'కు',
];

const FUZZY_THRESHOLD = 0.82;
const FUZZY_TIE_EPSILON = 0.02;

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

// Strips case suffixes glued onto place names, e.g. "Gajuwakalo" -> "gajuwaka",
// "గాజువాకలో" -> "గాజువాక", "Pendurthiki" -> "pendurthi".
export function stripAttachedSuffix(token) {
  if (typeof token !== 'string' || !token) {
    return '';
  }

  if (/[\u0C00-\u0C7F]/.test(token)) {
    for (const suffix of TELUGU_SUFFIXES) {
      if (token.length > suffix.length + 2 && token.endsWith(suffix)) {
        return token.slice(0, -suffix.length);
      }
    }
    return token;
  }

  for (const suffix of ENGLISH_SUFFIXES) {
    if (token.length >= suffix.length + 4 && token.endsWith(suffix)) {
      return token.slice(0, -suffix.length);
    }
  }

  return token;
}

function levenshtein(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => new Array(cols).fill(0));

  for (let i = 0; i < rows; i += 1) dp[i][0] = i;
  for (let j = 0; j < cols; j += 1) dp[0][j] = j;

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }

  return dp[rows - 1][cols - 1];
}

function similarity(a, b) {
  if (!a || !b) {
    return 0;
  }
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) {
    return 1;
  }
  return 1 - levenshtein(a, b) / maxLen;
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

function candidatePhrases(landmark) {
  return [landmark.name, ...(landmark.aliases || [])]
    .map(normalizeText)
    .filter(Boolean);
}

export async function resolveLandmark(text, { landmarks } = {}) {
  const rawQuery = normalizeText(text);
  if (!rawQuery) {
    return { status: 'none', matches: [] };
  }

  const query = rawQuery
    .split(' ')
    .map(stripAttachedSuffix)
    .filter(Boolean)
    .join(' ');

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
    const candidates = candidatePhrases(lm);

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
  const reverseMatches = allLandmarks.filter((lm) =>
    candidatePhrases(lm).some((c) => containsPhrase(c, query))
  );

  if (reverseMatches.length === 1) {
    return { status: 'matched', landmark: reverseMatches[0] };
  }
  if (reverseMatches.length > 1) {
    return { status: 'ambiguous', matches: reverseMatches };
  }

  // Tolerate small spelling/transliteration differences (e.g. Gajuvaka,
  // Duvada, maddilapale) without guessing when two places are equally close.
  const queryTokens = query.split(' ');
  const fuzzyMatches = [];

  for (const lm of allLandmarks) {
    const candidates = candidatePhrases(lm);
    let best = 0;

    for (const c of candidates) {
      const cTokens = c.split(' ');
      const n = cTokens.length;
      if (n === 0 || queryTokens.length < n) {
        continue;
      }
      for (let i = 0; i + n <= queryTokens.length; i += 1) {
        const window = queryTokens.slice(i, i + n).join(' ');
        const score = similarity(window, c);
        if (score > best) {
          best = score;
        }
      }
    }

    if (best >= FUZZY_THRESHOLD) {
      fuzzyMatches.push({ landmark: lm, score: best });
    }
  }

  if (fuzzyMatches.length === 0) {
    return { status: 'none', matches: [] };
  }

  const maxScore = Math.max(...fuzzyMatches.map((m) => m.score));
  const top = fuzzyMatches
    .filter((m) => m.score >= maxScore - FUZZY_TIE_EPSILON)
    .map((m) => m.landmark);

  if (top.length === 1) {
    return { status: 'matched', landmark: top[0] };
  }
  return { status: 'ambiguous', matches: top };
}
