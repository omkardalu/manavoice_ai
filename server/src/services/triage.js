import { SAFETY_WARNING_TE } from './safety.js';

export const MAX_NON_DANGER_QUESTIONS = 3;

export const SITUATION_FIELD_PRIORITY = [
  'injured',
  'trapped',
  'electricityNearWater',
  'liveWire',
  'gasLeak',
  'fire',
  'flooding',
  'fallenTree',
  'pipeBurst',
  'blockedDrain',
  'powerOut',
  'sparking',
  'fallenPole',
  'canalBreach',
  'roadDamage',
  'garbage',
  'deadAnimal',
];

export const SITUATION_FIELD_QUESTIONS = {
  injured: {
    te: 'ఎవరికైనా గాయం అయ్యిందా?',
    tenglish: 'Evarikaina gayam ayyinda?',
  },
  trapped: {
    te: 'ఎవరైనా చిక్కుకున్నారా?',
    tenglish: 'Evaraina chikkukunnara?',
  },
  electricityNearWater: {
    te: 'నీటి దగ్గర కరెంట్ ఉందా?',
    tenglish: 'Neeti daggara current unda?',
  },
  liveWire: {
    te: 'కరెంట్ తీగ కింద పడి ఉందా?',
    tenglish: 'Current wire kinda padi unda?',
  },
  gasLeak: {
    te: 'గ్యాస్ లీక్ ఉందా?',
    tenglish: 'Gas leak unda?',
  },
  fire: {
    te: 'మంట కనిపిస్తోందా?',
    tenglish: 'Manta kanipistonda?',
  },
  flooding: {
    te: 'నీరు ఎక్కువగా నిలిచిందా?',
    tenglish: 'Neeru ekkuvaga nilichinda?',
  },
  fallenTree: {
    te: 'చెట్టు పడిపోయిందా?',
    tenglish: 'Chettu padipoyinda?',
  },
  pipeBurst: {
    te: 'పైపు పగిలిందా?',
    tenglish: 'Pipe pagilinda?',
  },
  blockedDrain: {
    te: 'డ్రెయిన్ బ్లాక్ అయిందా?',
    tenglish: 'Drain block ayyinda?',
  },
  powerOut: {
    te: 'కరెంట్ లేదా?',
    tenglish: 'Current leda?',
  },
  sparking: {
    te: 'స్పార్క్ అవుతోందా?',
    tenglish: 'Spark avutonda?',
  },
  fallenPole: {
    te: 'స్తంభం పడిపోయిందా?',
    tenglish: 'Sthambham padipoyinda?',
  },
  canalBreach: {
    te: 'కాలువ గట్టు తెగిందా?',
    tenglish: 'Kaaluva gattu theginda?',
  },
  roadDamage: {
    te: 'రోడ్డు పాడైందా?',
    tenglish: 'Road paadinda?',
  },
  garbage: {
    te: 'చెత్త ఉందా?',
    tenglish: 'Chetta unda?',
  },
  deadAnimal: {
    te: 'చనిపోయిన జంతువు ఉందా?',
    tenglish: 'Chanipoyina janthuvu unda?',
  },
};

export function situationFactId(field) {
  return `situation_${field}`;
}

// Maps legacy triage fact ids to the structured situation field they answer.
export const FACT_TO_SITUATION_FIELD = {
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
  near_electrical: 'electricityNearWater',
  near_water: 'canalBreach',
  road_blocked_by_animal: 'roadDamage',
};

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
  gas_leak: [
    {
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
    {
      id: 'leak_source',
      question: {
        te: 'గ్యాస్ లీక్ ఎక్కడి నుండి వస్తోంది?',
        tenglish: 'Gas leak ekkadi nundi vastundi?',
      },
    },
  ],
  fire: [
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
    {
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
    {
      id: 'fire_spread',
      question: {
        te: 'మంట ఎంత దూరం పాకింది?',
        tenglish: 'Manta entha dooram paakinchindi?',
      },
    },
  ],
  fallen_tree: [
    {
      id: 'near_wires',
      question: {
        te: 'దగ్గరలో కరెంట్ వైర్లు ఉన్నాయా?',
        tenglish: 'Daggarlo current wires unnatunnaya?',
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
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
  ],
  flooding: [
    {
      id: 'near_wires',
      question: {
        te: 'నీటి దగ్గర కరెంట్ వైర్లు ఉన్నాయా?',
        tenglish: 'Neeti daggara current wires unnatunnaya?',
      },
    },
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
    {
      id: 'how_deep',
      question: {
        te: 'నీరు ఎంత లోతుగా ఉంది?',
        tenglish: 'Neeru entha deep ga undi?',
      },
    },
  ],
  canal_breach: [
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
    {
      id: 'near_electrical',
      question: {
        te: 'దగ్గరలో కరెంట్ వైర్ లేదా స్తంభం ఉందా?',
        tenglish: 'Daggarlo current wire leda sthambham unda?',
      },
    },
    {
      id: 'how_deep',
      question: {
        te: 'నీరు ఎంత లోతుగా ఉంది?',
        tenglish: 'Neeru entha deep ga undi?',
      },
    },
  ],
  road_damage: [
    {
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
    {
      id: 'near_electrical',
      question: {
        te: 'దగ్గరలో కరెంట్ వైర్ లేదా స్తంభం ఉందా?',
        tenglish: 'Daggarlo current wire leda sthambham unda?',
      },
    },
    {
      id: 'road_blocked',
      question: {
        te: 'రోడ్డు పూర్తిగా బ్లాక్ అయిందా?',
        tenglish: 'Road poorthiga block ayyinda?',
      },
    },
  ],
  garbage: [
    {
      id: 'near_homes',
      question: {
        te: 'ఇది ఇళ్లకి దగ్గరగా ఉందా?',
        tenglish: 'Idi illaki daggaraga unda?',
      },
    },
    {
      id: 'how_much',
      question: {
        te: 'చెత్త ఎంత ఎక్కువగా ఉంది?',
        tenglish: 'Chetta entha ekkuvaga undi?',
      },
    },
  ],
  dead_animal: [
    {
      id: 'road_blocked_by_animal',
      question: {
        te: 'ఇది రోడ్డుపై ఉందా?',
        tenglish: 'Idi road paina unda?',
      },
    },
    {
      id: 'near_water',
      question: {
        te: 'ఇది నీటి దగ్గర ఉందా?',
        tenglish: 'Idi neeti daggara unda?',
      },
    },
  ],
  other: [
    {
      id: 'anyone_hurt',
      question: {
        te: 'ఎవరికైనా గాయం అయ్యిందా?',
        tenglish: 'Evarikaina gayam ayyinda?',
      },
    },
    {
      id: 'anyone_trapped',
      question: {
        te: 'ఎవరైనా చిక్కుకున్నారా?',
        tenglish: 'Evaraina chikkukunnara?',
      },
    },
    {
      id: 'location_detail',
      question: {
        te: 'ఇంకొంచెం ఖచ్చితంగా చెప్పగలరా?',
        tenglish: 'Inkonchem exact ga cheppagalara?',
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
  gas_leak: {
    te: 'గ్యాస్ లీక్ ఉంటే స్విచ్‌లు లేదా మంట వెలిగించకండి. వెంటనే బయటకు వెళ్లి 1906కి కాల్ చేయండి. ప్రాణాపాయం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Gas leak unte switches leda manta veliginchakandi. Venthane bayataki velli 1906 ki call cheyandi. Pranapayam unte 112 ki call cheyandi.',
  },
  fire: {
    te: 'మంట లేదా పొగ ఉంటే దూరంగా ఉండండి. వెంటనే 101కి, ప్రాణాపాయం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Manta leda poga unte dooranga undandi. Venthane 101 ki, pranapayam unte 112 ki call cheyandi.',
  },
  fallen_tree: {
    te: 'పడిపోయిన చెట్టు వైర్ల దగ్గర ఉంటే దూరంగా ఉండండి. కరెంట్ ఉన్నట్టే భావించండి. ప్రమాదం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Padipoyina chettu wires daggara unte dooranga undandi. Current unnatte bhavinchandi. Pramadam unte 112 ki call cheyandi.',
  },
  flooding: {
    te: 'నీటిలో కరెంట్ తగిలే అవకాశం ఉంటే ఆ ప్రదేశంలో నడవకండి. ప్రాణాపాయం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Neetilo current tagile avakasam unte aa pradesam lo nadavakandi. Pranapayam unte 112 ki call cheyandi.',
  },
  canal_breach: {
    te: 'కాలువ గట్టు తెగిన ప్రదేశానికి దూరంగా ఉండండి. ప్రాణాపాయం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Kaaluva gattu thegina pradesaniki dooranga undandi. Pranapayam unte 112 ki call cheyandi.',
  },
  road_damage: {
    te: 'రోడ్డు పాడైన ప్రదేశంలో జాగ్రత్తగా ఉండండి, ప్రమాదం ఉంటే 112కి కాల్ చేయండి.',
    tenglish:
      'Road paadina pradesam lo jagrathaga undandi, pramadam unte 112 ki call cheyandi.',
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

// Sentences Gemini must never write: warnings, advice and helpline numbers.
export const WARNING_PATTERNS = [
  /ప్రమాదం/,
  /దూరంగా ఉండండి/,
  /ముట్టుకోకండి/,
  /ప్రాణాపాయం/,
  /కాల్ చేయండి/,
  /112/,
  /108/,
  /101/,
  /1906/,
  /\bpramadam\b/i,
  /\bdooranga\b/i,
  /\bmuttukokandi\b/i,
  /\bkandi\b/i,
  /\bcall\s+cheyandi\b/i,
  /\bstay\s+(far\s+)?away\b/i,
  /\bdon'?t\s+(touch|walk|go)\b/i,
  /\bdo not (touch|walk|go)\b/i,
  /\bhe[lp]pline\b/i,
  /\b(warning|danger|dangerous)\b/i,
  /\bemergency\b/i,
];

export function stripWarningSentences(text) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) return '';
  const sentences = raw.match(/[^.!?।]+[.!?।]?/g) || [];
  const kept = sentences
    .map((s) => s.trim())
    .filter((s) => s && !WARNING_PATTERNS.some((pattern) => pattern.test(s)));
  return kept.join(' ').trim();
}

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

const NEGATIVE_INJURY_PATTERNS = [
  /ఎవరికీ\s*గాయం\s*(?:లేదు|కాలేదు|అవ్వలేదు)/,
  /ఎవరికైనా\s*గాయం\s*(?:లేదు|కాలేదు)/,
  /గాయం\s*(?:లేదు|కాలేదు|అవ్వలేదు)/,
  /\bgayam\s*(?:ledu|kaaledu|kaledu|avvaledu)\b/i,
  /\bno\s*(?:one\s*)?(?:is\s*)?(?:hurt|injured)\b/i,
  /\bnobody\s*(?:is\s*)?(?:hurt|injured)\b/i,
  /\bnot\s*(?:hurt|injured)\b/i,
  /\b(?:ledu|kaadu|kadu)\s*(?:evariki|gayam)\b/i,
];

const POSITIVE_INJURY_PATTERNS = [
  /గాయం\s*(?:అయ్యింది|ఉంది|జరిగింది)/,
  /\bgayam\s*(?:ayyindi|undi|ayindi)\b/i,
  /\b(?:someone|somebody|one\s+person)\s*(?:is\s*)?(?:hurt|injured)\b/i,
  /\b(?:yeah|yes|avunu)\s*,?\s*(?:gayam|hurt|injured)\b/i,
];

export function isNegativeInjury(text) {
  return (
    typeof text === 'string' &&
    NEGATIVE_INJURY_PATTERNS.some((pattern) => pattern.test(text))
  );
}

export function isPositiveInjury(text) {
  return (
    typeof text === 'string' &&
    !isNegativeInjury(text) &&
    POSITIVE_INJURY_PATTERNS.some((pattern) => pattern.test(text))
  );
}

export function detectDanger(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  // "Evariki gayam kaledu" (nobody is hurt) is not a danger signal.
  if (isNegativeInjury(text)) return false;
  if (isPositiveInjury(text)) return true;
  return DANGER_PATTERNS.some((pattern) => pattern.test(text));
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
