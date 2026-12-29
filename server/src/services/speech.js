import { config } from '../config.js';

export const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';
export const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
export const DEFAULT_STT_MODEL = 'saaras:v4';
export const DEFAULT_TTS_MODEL = 'bulbul:v3';
export const DEFAULT_SPEAKER = 'shubh';
export const DEFAULT_LANGUAGE_CODE = 'te-IN';
export const MAX_TTS_CHARS = 2500;
export const MAX_STT_SECONDS = 30;

export async function transcribeAudio({
  buffer,
  mimeType = 'audio/webm',
  filename = 'audio.webm',
  languageCode = DEFAULT_LANGUAGE_CODE,
  apiKey = config.sarvamApiKey,
  fetchImpl = fetch,
}) {
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is required for speech-to-text.');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('Audio buffer is empty.');
  }

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), filename);
  form.append('model', DEFAULT_STT_MODEL);
  form.append('language_code', languageCode);
  form.append('mode', 'transcribe');

  const res = await fetchImpl(SARVAM_STT_URL, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: form,
  });

  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new Error(
      `Sarvam STT failed (${res.status})${details ? `: ${details.slice(0, 200)}` : ''}`
    );
  }

  const data = await res.json();
  return {
    transcript: typeof data?.transcript === 'string' ? data.transcript.trim() : '',
    languageCode: data?.language_code || languageCode,
  };
}

export async function synthesizeSpeech({
  text,
  languageCode = DEFAULT_LANGUAGE_CODE,
  speaker = DEFAULT_SPEAKER,
  apiKey = config.sarvamApiKey,
  fetchImpl = fetch,
}) {
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is required for text-to-speech.');
  }
  const cleanText = typeof text === 'string' ? text.trim() : '';
  if (!cleanText) {
    throw new Error('Text is required for text-to-speech.');
  }

  const truncated = cleanText.slice(0, MAX_TTS_CHARS);

  const res = await fetchImpl(SARVAM_TTS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': apiKey,
    },
    body: JSON.stringify({
      text: truncated,
      target_language_code: languageCode,
      model: DEFAULT_TTS_MODEL,
      speaker,
      output_audio_codec: 'wav',
    }),
  });

  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new Error(
      `Sarvam TTS failed (${res.status})${details ? `: ${details.slice(0, 200)}` : ''}`
    );
  }

  const data = await res.json();
  const audioBase64 = data?.audios?.[0] || '';
  if (!audioBase64) {
    throw new Error('Sarvam TTS returned no audio data.');
  }

  return {
    audioBase64,
    mimeType: 'audio/wav',
  };
}
