import { Router } from 'express';
import { completeTicket } from '../services/dispatch.js';

export function createTicketsRouter({ onIncidentUpdated } = {}) {
  const router = Router();

  router.post('/:id/done', async (req, res) => {
    try {
      const result = await completeTicket(req.params.id);
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }

      if (typeof onIncidentUpdated === 'function' && result.incident?._id) {
        onIncidentUpdated({ incidentId: result.incident._id.toString() });
      }

      return res.json({
        ticket: result.ticket,
        unlockedTicket: result.unlockedTicket,
        unlockedTickets: result.unlockedTickets || [],
        incident: result.incident,
      });
    } catch (err) {
      console.error('Ticket completion error:', err.message);
      return res.status(500).json({ error: 'Could not update ticket.' });
    }
  });

  return router;
}
