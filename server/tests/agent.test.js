import { describe, it, expect, vi } from 'vitest';
import {
  HISTORY_LIMIT,
  SYSTEM_PROMPT,
  VALID_INCIDENT_TYPES,
  buildContents,
  classifyIncidentTypeFallback,
  createGeminiClient,
  validateCreateIncidentArgs,
  runAgentTurn,
} from '../src/services/agent.js';

describe('agent service', () => {
  it('system prompt includes core safety and language rules', () => {
    expect(SYSTEM_PROMPT).toMatch(/Telugu/i);
    expect(SYSTEM_PROMPT).toMatch(/Tenglish/i);
    expect(SYSTEM_PROMPT).toMatch(/one question/i);
    expect(SYSTEM_PROMPT).toMatch(/pin code/i);
    expect(SYSTEM_PROMPT).toMatch(/feeder ID/i);
    expect(SYSTEM_PROMPT).toMatch(/ETA/i);
    expect(SYSTEM_PROMPT).toMatch(/place or landmark/i);
  });

  it('validates createIncident tool arguments', () => {
    expect(VALID_INCIDENT_TYPES).toEqual(
      expect.arrayContaining([
        'live_wire_water',
        'fallen_pole',
        'power_outage',
        'water_leak',
        'blocked_drain',
        'gas_leak',
        'fire',
        'other',
      ])
    );

    expect(
      validateCreateIncidentArgs({ type: 'power_outage', landmarkText: '  Gajuwaka  ' })
    ).toEqual({
      ok: true,
      value: { type: 'power_outage', landmarkText: 'Gajuwaka' },
    });

    expect(
      validateCreateIncidentArgs({ type: 'unknown', landmarkText: 'Gajuwaka' }).ok
    ).toBe(false);

    expect(
      validateCreateIncidentArgs({ type: 'power_outage', landmarkText: ' ' }).ok
    ).toBe(false);

    expect(validateCreateIncidentArgs(null).ok).toBe(false);
  });

  it('calls onCreateIncident when LLM emits valid createIncident tool call', async () => {
    const mockGenerateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: 'createIncident',
            args: { type: 'power_outage', landmarkText: 'Gajuwaka' },
          },
        ],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    name: 'createIncident',
                    args: { type: 'power_outage', landmarkText: 'Gajuwaka' },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Gajuwaka power outage report register chesamu.' }],
            },
          },
        ],
      });

    const onCreateIncident = vi.fn().mockResolvedValue({ incidentId: 'inc-123' });

    const result = await runAgentTurn({
      text: 'Gajuwaka lo current ledu',
      messages: [],
      llmClient: { generateContent: mockGenerateContent },
      onCreateIncident,
    });

    expect(onCreateIncident).toHaveBeenCalledWith({
      type: 'power_outage',
      landmarkText: 'Gajuwaka',
    });
    expect(result).toEqual({
      reply: 'Gajuwaka power outage report register chesamu.',
      incidentId: 'inc-123',
      safety: false,
    });
  });

  it('rejects invalid tool arguments and does not create an incident', async () => {
    const mockGenerateContent = vi.fn().mockResolvedValueOnce({
      functionCalls: [
        {
          name: 'createIncident',
          args: { type: 'earthquake', landmarkText: 'Gajuwaka' },
        },
      ],
      candidates: [],
    });

    const onCreateIncident = vi.fn();

    const result = await runAgentTurn({
      text: 'edho problem undi',
      messages: [],
      llmClient: { generateContent: mockGenerateContent },
      onCreateIncident,
    });

    expect(onCreateIncident).not.toHaveBeenCalled();
    expect(result.incidentId).toBeNull();
    expect(result.safety).toBe(false);
    expect(result.reply.length).toBeGreaterThan(0);
  });

  it('returns clarifying text when LLM asks a follow-up question', async () => {
    const mockGenerateContent = vi.fn().mockResolvedValueOnce({
      functionCalls: [],
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ text: 'Meeru ae area lo unnaru?' }],
          },
        },
      ],
    });

    const onCreateIncident = vi.fn();

    const result = await runAgentTurn({
      text: 'Current ledu',
      messages: [],
      llmClient: { generateContent: mockGenerateContent },
      onCreateIncident,
    });

    expect(onCreateIncident).not.toHaveBeenCalled();
    expect(result).toEqual({
      reply: 'Meeru ae area lo unnaru?',
      incidentId: null,
      safety: false,
    });
  });

  it('trims conversation history to the most recent messages', () => {
    const messages = Array.from({ length: HISTORY_LIMIT + 10 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: `message-${i}`,
    }));

    const contents = buildContents(messages, 'latest');

    expect(contents).toHaveLength(HISTORY_LIMIT + 1);
    expect(contents[0].parts[0].text).toBe(`message-10`);
    expect(contents[contents.length - 1].parts[0].text).toBe('latest');
  });

  it('retries once when the Gemini client fails transiently', async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary network error'))
      .mockResolvedValueOnce({ ok: true });

    const client = createGeminiClient({
      apiKey: 'test-key',
      model: 'test-model',
      timeoutMs: 1000,
      retries: 1,
      clientFactory: () => ({ models: { generateContent } }),
    });

    const result = await client.generateContent({
      contents: [],
      systemInstruction: 'sys',
      tools: [],
    });

    expect(result).toEqual({ ok: true });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it('times out a hanging Gemini request and fails after retries', async () => {
    const generateContent = vi.fn().mockImplementation(() => new Promise(() => {}));

    const client = createGeminiClient({
      apiKey: 'test-key',
      model: 'test-model',
      timeoutMs: 20,
      retries: 1,
      clientFactory: () => ({ models: { generateContent } }),
    });

    await expect(
      client.generateContent({ contents: [], systemInstruction: 'sys', tools: [] })
    ).rejects.toThrow(/timed out/i);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it('classifies incident types deterministically as an LLM fallback', () => {
    expect(classifyIncidentTypeFallback('Gajuwaka lo current ledu')).toBe('power_outage');
    expect(classifyIncidentTypeFallback('power cut in MVP colony')).toBe('power_outage');
    expect(classifyIncidentTypeFallback('water leak near the pipe')).toBe('water_leak');
    expect(classifyIncidentTypeFallback('drain block avutundi')).toBe('blocked_drain');
    expect(classifyIncidentTypeFallback('pole fell on the road')).toBe('fallen_pole');
    expect(classifyIncidentTypeFallback('నీరు లీక్ అవుతోంది')).toBe('water_leak');
    expect(classifyIncidentTypeFallback('hello there')).toBeNull();
  });
});
