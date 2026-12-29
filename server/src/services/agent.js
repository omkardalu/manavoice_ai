import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../config.js';
import { INCIDENT_TYPES } from '../models/Incident.js';

export const VALID_INCIDENT_TYPES = [...INCIDENT_TYPES];
export const HISTORY_LIMIT = 12;

const FALLBACK_KEYWORDS = {
  live_wire_water: [
    /live\s*wire/i,
    /wire.*water/i,
    /water.*wire/i,
    /current\s*wire/i,
    /స్పార్క్/,
    /కరెంట్\s*తీగ/,
  ],
  fallen_pole: [
    /fallen\s*pole/i,
    /pole\s*(fell|fallen|down|padindi|poyindi)/i,
    /స్తంభం.*పడ/,
    /పడిపోయిన\s*స్తంభం/,
  ],
  water_leak: [
    /water\s*leak/i,
    /pipe\s*leak/i,
    /leak(?:ing|s)?\b/i,
    /neell?u?\s*leak/i,
    /లీక్/,
  ],
  blocked_drain: [
    /blocked\s*drain/i,
    /drain\s*(?:block|blocked|overflow|clog)/i,
    /drainage/i,
    /\bdrain\b/i,
    /డ్రెయిన్/,
    /కాలువ/,
  ],
  power_outage: [
    /power\s*(?:cut|outage|off|ledu|ledhu)/i,
    /no\s*(?:power|current)/i,
    /current\s*(?:ledu|ledhu|poyindi|poindi|off|cut)/i,
    /కరెంట్\s*లేదు/,
    /విద్యుత్/,
  ],
};

export function classifyIncidentTypeFallback(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return null;
  }
  for (const type of Object.keys(FALLBACK_KEYWORDS)) {
    if (FALLBACK_KEYWORDS[type].some((pattern) => pattern.test(text))) {
      return type;
    }
  }
  return null;
}

export const SYSTEM_PROMPT = [
  'You are ManaVoice AI, a calm civic utility helpline assistant for Visakhapatnam.',
  "Reply briefly in the caller's language: Telugu script if they write in Telugu, or Tenglish (Telugu written in English letters) if they write in Tenglish or English.",
  'This is a real triage conversation: acknowledge what the caller said, give any urgent safety step only from the approved safety advice provided, then ask one question at a time.',
  'Never ask for pin codes or feeder IDs.',
  'Never invent an ETA, status update or safety advice.',
  'When the problem type and area or landmark are mentioned (for example "Gajuwaka lo current ledu" means power_outage at Gajuwaka), call the createIncident tool with only the place or landmark name in landmarkText, not a full sentence.',
  'Problem types: live_wire_water, fallen_pole, power_outage, water_leak, blocked_drain.',
  'If the caller already mentioned answers to triage questions, include them in facts as fact/answer pairs; never ask again for a fact already given.',
].join(' ');

export const CREATE_INCIDENT_TOOL = {
  name: 'createIncident',
  description:
    'Create a civic utility incident once both the problem type and location landmark are known.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        enum: VALID_INCIDENT_TYPES,
        description: 'Category of the utility issue.',
      },
      landmarkText: {
        type: Type.STRING,
        description: 'Area or landmark name mentioned by the caller.',
      },
      facts: {
        type: Type.ARRAY,
        description:
          'Optional triage fact/answer pairs the caller already stated, e.g. anyone_hurt, scope.',
        items: {
          type: Type.OBJECT,
          properties: {
            fact: { type: Type.STRING },
            answer: { type: Type.STRING },
          },
          required: ['fact', 'answer'],
        },
      },
    },
    required: ['type', 'landmarkText'],
  },
};

export function validateCreateIncidentArgs(args) {
  if (!args || typeof args !== 'object') {
    return { ok: false, error: 'Tool arguments must be an object.' };
  }

  const type = typeof args.type === 'string' ? args.type.trim() : '';
  const landmarkText =
    typeof args.landmarkText === 'string' ? args.landmarkText.trim() : '';

  if (!VALID_INCIDENT_TYPES.includes(type)) {
    return { ok: false, error: `Invalid incident type: ${type || 'empty'}` };
  }

  if (landmarkText.length < 2 || landmarkText.length > 120) {
    return {
      ok: false,
      error: 'landmarkText must be between 2 and 120 characters.',
    };
  }

  const value = { type, landmarkText };

  if (args.facts !== undefined) {
    if (!Array.isArray(args.facts)) {
      return { ok: false, error: 'facts must be an array.' };
    }
    const facts = [];
    for (const item of args.facts.slice(0, 10)) {
      const fact = typeof item?.fact === 'string' ? item.fact.trim() : '';
      const answer = typeof item?.answer === 'string' ? item.answer.trim() : '';
      if (!fact || !answer || fact.length > 60 || answer.length > 300) {
        return { ok: false, error: 'Invalid triage fact entry.' };
      }
      facts.push({ fact, answer });
    }
    value.facts = facts;
  }

  return {
    ok: true,
    value,
  };
}

function extractText(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  return parts
    .filter((part) => typeof part?.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
}

export function buildContents(messages, currentText) {
  const history = (messages || []).slice(-HISTORY_LIMIT).map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.text }],
  }));

  history.push({
    role: 'user',
    parts: [{ text: currentText }],
  });

  return history;
}

export function createGeminiClient({
  apiKey = config.geminiApiKey,
  model = config.geminiModel,
  timeoutMs = 15_000,
  retries = 1,
  clientFactory,
} = {}) {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required to call Gemini.');
  }
  if (!model) {
    throw new Error('GEMINI_MODEL is required to call Gemini.');
  }

  const ai = clientFactory ? clientFactory({ apiKey }) : new GoogleGenAI({ apiKey });

  function callOnce(args) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Gemini request timed out.')),
        timeoutMs
      );
    });

    return Promise.race([
      ai.models.generateContent({
        model,
        contents: args.contents,
        config: {
          systemInstruction: args.systemInstruction,
          tools: args.tools,
        },
      }),
      timeout,
    ]).finally(() => clearTimeout(timer));
  }

  return {
    async generateContent(args) {
      let lastError;
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
          return await callOnce(args);
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    },
  };
}

export function buildTriagePrompt({
  lang,
  safetyAdvice,
  nextQuestion,
  summary,
  stage,
  danger,
  incidentCreated,
  nextSteps,
}) {
  const parts = [
    'You are ManaVoice AI, a calm civic utility helpline assistant for Visakhapatnam.',
    lang === 'te'
      ? 'Reply in Telugu script.'
      : 'Reply in Tenglish (Telugu written in English letters).',
    'Write ONE short reply (1-3 sentences). Do not use bullet points.',
    'First acknowledge what the caller just said in one short sentence.',
    `Include this approved safety advice exactly, word for word: "${safetyAdvice}". Do not add any other safety advice.`,
    'Never ask for pin codes or feeder IDs. Never invent an ETA or status update.',
    'Ask only one question in the whole reply.',
  ];

  if (stage === 'confirm') {
    parts.push(
      `Then summarise the problem and location: ${summary}. Then ask one confirmation question: "Idi correct ena? (Avunu / Ledu)".`
    );
  } else if (stage === 'danger_summary') {
    parts.push(
      `Then summarise the problem and location: ${summary}. Say that a ticket has been created and what happens next: ${nextSteps}.`
    );
  } else if (stage === 'confirm_retry') {
    parts.push(
      'Ask the caller to answer the confirmation with Avunu (yes) or Ledu (no).'
    );
  } else {
    if (danger && incidentCreated) {
      parts.push('Say briefly that their report is registered and a ticket is created.');
    }
    parts.push(
      `Then ask exactly this one question: "${nextQuestion}". Do not ask anything else.`
    );
  }

  return parts.join(' ');
}

export async function generateTriageReply({
  llmClient,
  history = [],
  text,
  context,
}) {
  const client = llmClient || createGeminiClient();
  const systemInstruction = buildTriagePrompt(context);
  const contents = buildContents(history, text);
  const response = await client.generateContent({
    contents,
    systemInstruction,
    tools: [],
  });
  return extractText(response);
}

export async function runAgentTurn({
  text,
  messages = [],
  llmClient,
  onCreateIncident,
}) {
  const client = llmClient || createGeminiClient();
  const contents = buildContents(messages, text);
  const tools = [{ functionDeclarations: [CREATE_INCIDENT_TOOL] }];

  const firstResponse = await client.generateContent({
    contents,
    systemInstruction: SYSTEM_PROMPT,
    tools,
  });

  const functionCalls = firstResponse?.functionCalls || [];
  const createCall = functionCalls.find(
    (call) => call?.name === 'createIncident'
  );

  if (!createCall) {
    const reply =
      extractText(firstResponse) ||
      'Mee problem gurinchi inkonchem detail ga cheppagalara?';
    return { reply, incidentId: null, safety: false };
  }

  const validation = validateCreateIncidentArgs(createCall.args);
  if (!validation.ok) {
    return {
      reply: 'Dayachesi problem mariyu exact landmark malli cheppagalara?',
      incidentId: null,
      safety: false,
    };
  }

  const created = await onCreateIncident(validation.value);
  if (created?.skipFollowUp) {
    return {
      reply: created.reply,
      incidentId: created.incidentId ? String(created.incidentId) : null,
      safety: false,
    };
  }

  const incidentId = created?.incidentId ? String(created.incidentId) : null;

  const modelContent = firstResponse?.candidates?.[0]?.content;
  let reply = '';

  if (modelContent) {
    const followUpContents = [
      ...contents,
      modelContent,
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: 'createIncident',
              response: {
                ok: true,
                incidentId,
                type: validation.value.type,
                landmarkText: validation.value.landmarkText,
              },
            },
          },
        ],
      },
    ];

    const secondResponse = await client.generateContent({
      contents: followUpContents,
      systemInstruction: SYSTEM_PROMPT,
      tools,
    });
    reply = extractText(secondResponse);
  }

  if (!reply) {
    reply = `${validation.value.landmarkText} daggara mee report register chesamu.`;
  }

  return {
    reply,
    incidentId,
    safety: false,
  };
}
