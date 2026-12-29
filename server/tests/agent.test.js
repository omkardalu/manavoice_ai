import { describe, it, expect, vi } from 'vitest';
import {
  SYSTEM_PROMPT,
  VALID_INCIDENT_TYPES,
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
  });

  it('validates createIncident tool arguments', () => {
    expect(VALID_INCIDENT_TYPES).toEqual([
      'live_wire_water',
      'fallen_pole',
      'power_outage',
      'water_leak',
      'blocked_drain',
    ]);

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
});
