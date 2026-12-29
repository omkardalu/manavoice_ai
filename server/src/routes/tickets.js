import { Router } from 'express';
import { completeTicket } from '../services/dispatch.js';

export function createTicketsRouter() {
  const router = Router();

  router.post('/:id/done', async (req, res) => {
    try {
      const result = await completeTicket(req.params.id);
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        ticket: result.ticket,
        unlockedTicket: result.unlockedTicket,
        incident: result.incident,
      });
    } catch (err) {
      console.error('Ticket completion error:', err.message);
      return res.status(500).json({ error: 'Could not update ticket.' });
    }
  });

  return router;
}
