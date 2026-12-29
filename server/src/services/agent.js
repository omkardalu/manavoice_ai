import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../config.js';
import { INCIDENT_TYPES } from '../models/Incident.js';

export const VALID_INCIDENT_TYPES = [...INCIDENT_TYPES];

export const SYSTEM_PROMPT = [
  'You are ManaVoice AI, a calm civic utility helpline assistant for Visakhapatnam.',
  'Reply briefly (1-2 short sentences) in the caller\'s language: Telugu script if they write in Telugu, or Tenglish (Telugu written in English letters) if they write in Tenglish or English.',
  'Ask only one question at a time.',
  'Never ask for pin codes or feeder IDs.',
  'Never invent an ETA or status update.',
  'As soon as both the problem type and the area or landmark are mentioned (for example "Gajuwaka lo current ledu" means power_outage at Gajuwaka), call the createIncident tool immediately. Do not ask extra follow-up questions before calling the tool.',
  'Problem types: live_wire_water, fallen_pole, power_outage, water_leak, blocked_drain.',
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

function buildContents(messages, currentText) {
  const history = (messages || []).map((msg) => ({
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
} = {}) {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required to call Gemini.');
  }
  if (!model) {
    throw new Error('GEMINI_MODEL is required to call Gemini.');
  }

  const ai = new GoogleGenAI({ apiKey });

  return {
    generateContent({ contents, systemInstruction, tools }) {
      return ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools,
        },
      });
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
