const TELUGU_SCRIPT = /[\u0C00-\u0C7F]/;

export const TYPE_LABELS = {
  tenglish: {
    live_wire_water: 'live wire in water',
    fallen_pole: 'fallen pole',
    power_outage: 'power outage',
    water_leak: 'water leak',
    blocked_drain: 'blocked drain',
  },
  te: {
    live_wire_water: 'నీటిలో కరెంట్ తీగ',
    fallen_pole: 'పడిపోయిన స్తంభం',
    power_outage: 'కరెంట్ లేకపోవడం',
    water_leak: 'నీటి లీక్',
    blocked_drain: 'బ్లాక్ అయిన డ్రెయిన్',
  },
};

export function detectLanguage(text) {
  return TELUGU_SCRIPT.test(String(text || '')) ? 'te' : 'tenglish';
}

export function pickTtsLanguageCode(text) {
  return TELUGU_SCRIPT.test(String(text || '')) ? 'te-IN' : 'en-IN';
}

export function getTypeLabel(lang, type) {
  const table = TYPE_LABELS[lang] || TYPE_LABELS.tenglish;
  return table[type] || type;
}

export function etaLabel(lang, minutes) {
  return lang === 'te'
    ? `అంచనా సమయం (మాక్): ${minutes} నిమిషాలు.`
    : `Mock ETA: ${minutes} min.`;
}

export function confirmLandmarkReply(lang, { landmarkName, type }) {
  const typeLabel = getTypeLabel(lang, type);
  if (lang === 'te') {
    return `మీరు చెప్పింది "${landmarkName}" దగ్గర ${typeLabel} — ఇది సరైనదేనా? (అవును అని చెప్పండి.)`;
  }
  return `Meeru cheppindi "${landmarkName}" daggara ${typeLabel} — idi correct ena? (Yes / Avunu ani confirm cheyandi.)`;
}

export function unknownLandmarkReply(lang, landmarkText) {
  if (lang === 'te') {
    return `"${landmarkText}" నా జాబితాలో లేదు. దయచేసి దగ్గరలో ఉన్న ప్రధాన ల్యాండ్‌మార్క్ లేదా ఏరియా పేరు చెప్పగలరా?`;
  }
  return `"${landmarkText}" naa list lo ledu. Dayachesi daggara unna main landmark leka area peru cheppagalara?`;
}

export function ambiguousLandmarkReply(lang, names) {
  if (lang === 'te') {
    return `ఇది ఏ ఏరియా గురించి? ఎంపికలు: ${names}. దయచేసి ఒకటి చెప్పండి.`;
  }
  return `Idi ae area gurinchi? Options: ${names}. Dayachesi okati cheppandi.`;
}

export function deniedLandmarkReply(lang) {
  if (lang === 'te') {
    return 'సరే, సరైన ల్యాండ్‌మార్క్ లేదా ఏరియా పేరు మళ్లీ చెప్పగలరా?';
  }
  return 'Sare, correct landmark leka area peru malli cheppagalara?';
}

export function landmarkMissingReply(lang) {
  if (lang === 'te') {
    return 'ఆ ల్యాండ్‌మార్క్ దొరకలేదు. దయచేసి మీ దగ్గర ఉన్న సరైన ల్యాండ్‌మార్క్ చెప్పగలరా?';
  }
  return 'Aa landmark dorakaledu. Dayachesi mee daggara unna correct landmark cheppagalara?';
}

export function createdReply(lang, { landmarkName, type, etaMinutes }) {
  const typeLabel = getTypeLabel(lang, type);
  const eta = etaLabel(lang, etaMinutes);
  if (lang === 'te') {
    return `${landmarkName} దగ్గర ${typeLabel} రిపోర్ట్ నమోదు చేశాము. ${eta}`;
  }
  return `${landmarkName} daggara ${typeLabel} report register chesamu. ${eta}`;
}

export function mergedReply(lang, { landmarkName, type, households, etaMinutes }) {
  const typeLabel = getTypeLabel(lang, type);
  const eta = etaLabel(lang, etaMinutes);
  if (lang === 'te') {
    return `${landmarkName} దగ్గర ఉన్న ${typeLabel} రిపోర్ట్‌లో మీ కాల్ చేర్చాము (ఇళ్లు: ${households}). ${eta}`;
  }
  return `${landmarkName} daggara unna ${typeLabel} report lo mee call add chesamu (households: ${households}). ${eta}`;
}

export function geocodedConfirmReply(lang, { placeName }) {
  if (lang === 'te') {
    return `మీరు చెప్పింది "${placeName}" (విశాఖపట్నం దగ్గర) — ఇది సరైనదేనా? (అవును అని చెప్పండి.)`;
  }
  return `Meeru cheppindi "${placeName}" (Visakhapatnam daggara) — idi correct ena? (Yes / Avunu ani confirm cheyandi.)`;
}

export function askNearbyLandmarkReply(lang) {
  if (lang === 'te') {
    return 'ఆ ప్రదేశం నా జాబితాలో లేదు, మ్యాప్‌లో కూడా దొరకలేదు. దయచేసి దగ్గరలో ఉన్న ప్రధాన ల్యాండ్‌మార్క్ ఒకటి చెప్పండి.';
  }
  return 'Aa place naa list lo ledu, map lo kuda dorakaledu. Dayachesi daggara unna main landmark okati cheppandi.';
}

export function needsReviewCreatedReply(lang, { landmarkText, etaMinutes }) {
  const eta = etaLabel(lang, etaMinutes);
  if (lang === 'te') {
    return `మీ మాటల్లోనే "${landmarkText}" గా నమోదు చేశాము. లొకేషన్ ఇంకా ధృవీకరించాల్సి ఉంది (needs review). ${eta}`;
  }
  return `Mee matallo ne "${landmarkText}" ga report register chesamu. Location inka verify kavali (needs review). ${eta}`;
}

export function fallbackBusyReply(lang) {
  if (lang === 'te') {
    return 'ప్రస్తుతం AI సేవ కొంచెం బిజీగా ఉంది. దయచేసి మీ సమస్య (కరెంట్ / నీరు / డ్రెయిన్) మరియు ఏరియా పేరు చెప్పండి.';
  }
  return 'Ippudu AI service koncham busy ga undi. Dayachesi mee problem (current / water / drain) mariyu area peru cheppandi.';
}
