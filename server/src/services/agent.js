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
  'Reply briefly (1-2 short sentences) in the caller\'s language: Telugu script if they write in Telugu, or Tenglish (Telugu written in English letters) if they write in Tenglish or English.',
  'Ask only one question at a time.',
  'Never ask for pin codes or feeder IDs.',
  'Never invent an ETA or status update.',
  'As soon as both the problem type and the area or landmark are mentioned (for example "Gajuwaka lo current ledu" means power_outage at Gajuwaka), call the createIncident tool immediately. Do not ask extra follow-up questions before calling the tool.',
  'Problem types: live_wire_water, fallen_pole, power_outage, water_leak, blocked_drain.',
  'When calling createIncident, put only the place or landmark name in landmarkText, not a full sentence.',
  'Only ask one short clarifying question if the problem type or landmark is missing.',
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

  return {
    ok: true,
    value: { type, landmarkText },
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
