import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Session } from '../models/Session.js';
import { runAgentTurn } from '../services/agent.js';

export function createTurnRouter({ llmClient } = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    const callerId =
      typeof req.body?.callerId === 'string' ? req.body.callerId.trim() : '';
    const text =
      typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (!callerId || !text) {
      return res.status(400).json({
        error: 'Both callerId and text are required.',
      });
    }

    try {
      let session = await Session.findOne({ callerId });
      if (!session) {
        session = new Session({ callerId, messages: [] });
      }

      const history = session.messages.map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const result = await runAgentTurn({
        text,
        messages: history,
        llmClient,
        onCreateIncident: async ({ type, landmarkText }) => {
          const incident = await Incident.create({
            type,
            landmarkText,
            reporters: [callerId],
            households: 1,
            priority: 'normal',
            status: 'open',
          });
          return { incidentId: incident._id.toString() };
        },
      });

      session.messages.push({ role: 'user', text });
      session.messages.push({ role: 'assistant', text: result.reply });
      if (result.incidentId) {
        session.incidentId = result.incidentId;
      }
      await session.save();

      return res.json({
        reply: result.reply,
        incidentId: result.incidentId,
        safety: Boolean(result.safety),
      });
    } catch (err) {
      console.error('Turn error:', err.message);
      return res.status(502).json({
        error: 'Could not process the message right now. Please try again.',
      });
    }
  });

  return router;
}
