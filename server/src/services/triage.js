import { SAFETY_WARNING_TE } from './safety.js';

export const MAX_NON_DANGER_QUESTIONS = 3;

export const DANGER_TYPES = new Set(['live_wire_water', 'fallen_pole']);

export const TRIAGE_FACTS = {
  live_wire_water: [
    {
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
    {
      id: 'water_touching_wire',
      question: {
        te: 'ఆ వైర్‌ని నీరు తాకుతోందా?',
        tenglish: 'Aa wire ni neeru thaakutunda?',
      },
    },
    {
      id: 'people_nearby',
      question: {
        te: 'దగ్గరలో జనం ఉన్నారా?',
        tenglish: 'Daggarlo janam unnara?',
      },
    },
  ],
  fallen_pole: [
    {
      id: 'wires_down_sparking',
      question: {
        te: 'వైర్లు కింద పడి స్పార్క్ అవుతున్నాయా?',
        tenglish: 'Wires kinda padi spark avutunnaya?',
      },
    },
    {
      id: 'road_blocked',
      question: {
        te: 'రోడ్డు బ్లాక్ అయిందా?',
        tenglish: 'Road block ayyinda?',
      },
    },
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
  ],
  power_outage: [
    {
      id: 'scope',
      question: {
        te: 'ఒకే ఇంటికా లేదా మొత్తం వీధికా?',
        tenglish: 'Oke intika leda motham veedhika?',
      },
    },
    {
      id: 'since_when',
      question: {
        te: 'ఎప్పటి నుండి కరెంట్ లేదు?',
        tenglish: 'Eppati nundi current ledu?',
      },
    },
    {
      id: 'sparks_or_smell',
      question: {
        te: 'స్పార్క్ లేదా కాలిన వాసన ఉందా?',
        tenglish: 'Spark leda kaalina vaasana unda?',
      },
    },
    {
      id: 'medical_equipment',
      question: {
        te: 'ఎవరైనా వైద్య పరికరాలపై ఉన్నారా?',
        tenglish: 'Evaraina vaidya parikaralapai unnara?',
      },
    },
  ],
  water_leak: [
    {
      id: 'how_much',
      question: {
        te: 'లీక్ ఎంత ఎక్కువగా ఉంది?',
        tenglish: 'Leak entha ekkuvaga undi?',
      },
    },
    {
      id: 'near_pole_or_wire',
      question: {
        te: 'ఇది స్తంభం లేదా వైర్ దగ్గర ఉందా?',
        tenglish: 'Idi sthambham leda wire daggara unda?',
      },
    },
    {
      id: 'drinking_water_dirty',
      question: {
        te: 'తాగే నీరు మురికిగా ఉందా?',
        tenglish: 'Taage neeru murikiga unda?',
      },
    },
  ],
  blocked_drain: [
    {
      id: 'water_entering_homes',
      question: {
        te: 'నీరు ఇళ్లలోకి వస్తోందా?',
        tenglish: 'Neeru illaloki vastonda?',
      },
    },
    {
      id: 'open_manhole',
      question: {
        te: 'మ్యాన్‌హోల్ తెరిచి ఉందా?',
        tenglish: 'Manhole terichi unda?',
      },
    },
    {
      id: 'near_electricity',
      question: {
        te: 'ఇది కరెంట్ తీగ లేదా స్తంభం దగ్గర ఉందా?',
        tenglish: 'Idi current wire leda sthambham daggara unda?',
      },
    },
  ],
};

// Reviewed safety advice. Gemini must use these lines verbatim and must not
// invent any other safety instruction.
export const SAFETY_ADVICE = {
  live_wire_water: {
    te: 'ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి. షాక్ తగిలిన వారిని ముట్టుకోకండి. ప్రాణాపాయం ఉంటే 112కి, గాయం ఉంటే 108కి కాల్ చేయండి.',
    tenglish:
      'Pramadam! Aa wire, sthambham, neetiki dooranga undandi. Shock tagilina vaarini muttukokandi. Pranapayam unte 112 ki, gayam unte 108 ki call cheyandi.',
  },
  fallen_pole: {
    te: 'పడిపోయిన ప్రతి వైర్‌ని కరెంట్ ఉన్నట్టే భావించండి. దానికి దూరంగా ఉండండి. నీటిలో కరెంట్ దగ్గర నడవకండి. ప్రాణాపాయం ఉంటే 112కి, గాయం ఉంటే 108కి కాల్ చేయండి.',
    tenglish:
      'Padipoyina prathi wire ni current unnatte bhavinchandi. Daani ki dooranga undandi. Neetilo current daggara nadavakandi. Pranapayam unte 112 ki, gayam unte 108 ki call cheyandi.',
  },
  power_outage: {
    te: 'స్పార్క్ లేదా కాలిన వాసన వస్తే వెంటనే దూరంగా ఉండి 112కి కాల్ చేయండి. వైద్య పరికరాలపై ఉన్నవారు ఉంటే వెంటనే 108కి కాల్ చేయండి.',
    tenglish:
      'Spark leda kaalina vaasana vasthe venthane dooranga undi 112 ki call cheyandi. Vaidya parikaralapai unnavaru unte venthane 108 ki call cheyandi.',
  },
  water_leak: {
    te: 'నీటిలో కరెంట్ తగిలే అవకాశం ఉంటే ఆ ప్రదేశంలో నడవకండి. స్తంభం లేదా వైర్ దగ్గర లీక్ ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Neetilo current tagile avakasam unte aa pradesam lo nadavakandi. Sthambham leda wire daggara leak unte 112 ki call cheyandi.',
  },
  blocked_drain: {
    te: 'తెరిచిన మ్యాన్‌హోల్ లేదా కరెంట్ దగ్గర ఉన్న నీటిలో నడవకండి. ప్రమాదం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Terichina manhole leda current daggara unna neetilo nadavakandi. Pramadam unte 112 ki call cheyandi.',
  },
  general: {
    te: 'ప్రాణాపాయం ఉంటే వెంటనే 112కి, గాయం ఉంటే 108కి కాల్ చేయండి.',
    tenglish:
      'Pranapayam unte venthane 112 ki, gayam unte 108 ki call cheyandi.',
  },
};

export const URGENT_DANGER_WARNING = {
  te: SAFETY_WARNING_TE,
  tenglish:
    'Pramadam! Aa wire, sthambham, neetiki dooranga undandi. Shock tagilina vaarini muttukokandi. Venthane 112 ki call cheyandi.',
};

const DANGER_PATTERNS = [
  /\bspark(?:s|ing)?\b/i,
  /\blive\s*wire\b/i,
  /\bshock\b/i,
  /\bfire\b/i,
  /\bnippu\b/i,
  /స్పార్క్/,
  /షాక్/,
  /మంట/,
  /\bhurt\b/i,
  /\binjur/i,
  /\btrapped\b/i,
  /\bgayam\b/i,
  /గాయం/,
  /చిక్కుకున్న/,
  /\boxygen\b/i,
  /\bventilator\b/i,
  /medical\s*equipment/i,
  /వైద్య\s*పరికర/,
  /\bmanhole\s*open\b/i,
  /తెరిచిన\s*మ్యాన్/,
  /burning\s*smell/i,
  /kaalina\s*vaasana/i,
  /కాలిన\s*వాసన/,
  /\bcurrent\b.*\bwater\b/i,
  /\bwater\b.*\bcurrent\b/i,
];

export function detectDanger(text) {
  return (
    typeof text === 'string' &&
    text.trim().length > 0 &&
    DANGER_PATTERNS.some((pattern) => pattern.test(text))
  );
}

export function isDangerType(type) {
  return DANGER_TYPES.has(type);
}

export function getFactIds(type) {
  return (TRIAGE_FACTS[type] || []).map((f) => f.id);
}

export function isValidFact(type, factId) {
  return getFactIds(type).includes(factId);
}

export function getFact(type, factId) {
  return (TRIAGE_FACTS[type] || []).find((f) => f.id === factId) || null;
}

export function getSafetyAdvice(type, lang) {
  const key = SAFETY_ADVICE[type] ? type : 'general';
  return SAFETY_ADVICE[key][lang] || SAFETY_ADVICE[key].tenglish;
}

export function nextUnknownFact(type, facts = {}, askedFacts = []) {
  const list = TRIAGE_FACTS[type] || [];
  return (
    list.find(
      (f) =>
        facts[f.id] === undefined &&
        !askedFacts.includes(f.id)
    ) || null
  );
}

export function factsToAnswerList(type, facts = {}, lang = 'tenglish') {
  return (TRIAGE_FACTS[type] || [])
    .filter((f) => facts[f.id] !== undefined)
    .map((f) => ({
      fact: f.id,
      question: f.question[lang] || f.question.tenglish,
      answer: String(facts[f.id]),
    }));
}
