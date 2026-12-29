import { Router } from 'express';
import multer from 'multer';
import {
  transcribeAudio as defaultTranscribeAudio,
  synthesizeSpeech as defaultSynthesizeSpeech,
} from '../services/speech.js';
import { pickTtsLanguageCode } from '../services/replies.js';
import { processTextTurn, MAX_CALLER_ID_LENGTH } from './turn.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

export function createVoiceRouter({
  llmClient,
  onIncidentUpdated,
  speechService = {
    transcribeAudio: defaultTranscribeAudio,
    synthesizeSpeech: defaultSynthesizeSpeech,
  },
  geocoder,
} = {}) {
  const router = Router();

  router.post('/turn', upload.single('audio'), async (req, res) => {
    const callerId =
      typeof req.body?.callerId === 'string' ? req.body.callerId.trim() : '';

    if (callerId.length > MAX_CALLER_ID_LENGTH) {
      return res.status(400).json({
        error: `callerId must be ${MAX_CALLER_ID_LENGTH} characters or fewer.`,
      });
    }
    if (!callerId) {
      return res.status(400).json({ error: 'callerId is required.' });
    }
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: 'An audio recording is required.' });
    }

    try {
      const stt = await speechService.transcribeAudio({
        buffer: req.file.buffer,
        mimeType: req.file.mimetype || 'audio/webm',
        filename: req.file.originalname || 'audio.webm',
      });

      const transcript = (stt?.transcript || '').trim();
      if (!transcript) {
        return res.status(422).json({
          error:
            'Could not hear speech clearly. Please speak again or type your message.',
        });
      }

      const turnResult = await processTextTurn({
        callerId,
        text: transcript,
        llmClient,
        onIncidentUpdated,
        geocoder,
      });

      let audioBase64 = null;
      let audioMimeType = null;
      let ttsError = null;

      try {
        const tts = await speechService.synthesizeSpeech({
          text: turnResult.reply,
          languageCode: pickTtsLanguageCode(turnResult.reply),
        });
        audioBase64 = tts.audioBase64;
        audioMimeType = tts.mimeType || 'audio/wav';
      } catch (err) {
        console.error('TTS error:', err.message);
        ttsError = 'Audio playback unavailable right now; reply shown as text.';
      }

      return res.json({
        transcript,
        reply: turnResult.reply,
        incidentId: turnResult.incidentId,
        safety: turnResult.safety,
        audioBase64,
        audioMimeType,
        ...(ttsError ? { ttsError } : {}),
      });
    } catch (err) {
      console.error('Voice turn error:', err.message);
      return res.status(502).json({
        error:
          err.message ||
          'Voice service failed. Please try again or use the text box.',
      });
    }
  });

  return router;
}
