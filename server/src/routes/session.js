import { Router } from 'express';
import { Session } from '../models/Session.js';

export function createSessionRouter() {
  const router = Router();

  router.get('/:callerId', async (req, res) => {
    try {
      const callerId =
        typeof req.params.callerId === 'string' ? req.params.callerId.trim() : '';
      if (!callerId) {
        return res.status(400).json({ error: 'callerId is required.' });
      }
      const session = await Session.findOne({ callerId }).lean();
      return res.json({
        callerId,
        messages: (session?.messages || []).map((m) => ({
          role: m.role,
          text: m.text,
        })),
        memory: session?.memory || null,
        language: session?.language || 'tenglish',
      });
    } catch (err) {
      console.error('Session load error:', err.message);
      return res.status(500).json({ error: 'Could not load session.' });
    }
  });

  return router;
}
