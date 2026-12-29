import { describe, it, expect, vi } from 'vitest';
import {
  SARVAM_STT_URL,
  SARVAM_TTS_URL,
  MAX_TTS_CHARS,
  transcribeAudio,
  synthesizeSpeech,
} from '../src/services/speech.js';

describe('speech service', () => {
  it('calls Sarvam STT REST endpoint with api-subscription-key and saaras:v4', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        request_id: 'req-1',
        transcript: 'గాజువాకలో కరెంట్ లేదు',
        language_code: 'te-IN',
      }),
    });

    const result = await transcribeAudio({
      buffer: Buffer.from('fake-audio-bytes'),
      mimeType: 'audio/webm',
      filename: 'voice.webm',
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe(SARVAM_STT_URL);
    expect(options.method).toBe('POST');
    expect(options.headers['api-subscription-key']).toBe('test-key');
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('model')).toBe('saaras:v4');
    expect(options.body.get('mode')).toBe('transcribe');
    expect(options.body.get('language_code')).toBe('te-IN');

    expect(result).toEqual({
      transcript: 'గాజువాకలో కరెంట్ లేదు',
      languageCode: 'te-IN',
    });
  });

  it('throws readable error when STT fails or key is missing', async () => {
    await expect(
      transcribeAudio({ buffer: Buffer.from('x'), apiKey: '' })
    ).rejects.toThrow(/SARVAM_API_KEY/i);

    const failFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => 'Invalid audio format',
    });

    await expect(
      transcribeAudio({
        buffer: Buffer.from('bad'),
        apiKey: 'test-key',
        fetchImpl: failFetch,
      })
    ).rejects.toThrow(/400/);
  });

  it('calls Sarvam TTS REST endpoint with bulbul:v3 and truncates to 2500 chars', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        request_id: 'req-2',
        audios: ['UklGRg=='],
      }),
    });

    const longText = 'అ'.repeat(MAX_TTS_CHARS + 200);
    const result = await synthesizeSpeech({
      text: longText,
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe(SARVAM_TTS_URL);
    expect(options.headers['api-subscription-key']).toBe('test-key');

    const body = JSON.parse(options.body);
    expect(body.model).toBe('bulbul:v3');
    expect(body.target_language_code).toBe('te-IN');
    expect(body.text.length).toBe(MAX_TTS_CHARS);
    expect(body.output_audio_codec).toBe('wav');

    expect(result).toEqual({
      audioBase64: 'UklGRg==',
      mimeType: 'audio/wav',
    });
  });
});
