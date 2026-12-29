import { Router } from 'express';
import { Incident } from '../models/Incident.js';
import { Ticket } from '../models/Ticket.js';
import { PRIORITY_RANK } from '../services/dedup.js';
import { verifyIncident } from '../services/verification.js';

export function createIncidentsRouter({ onIncidentUpdated } = {}) {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const incidents = await Incident.find({}).lean();
      const tickets = await Ticket.find({}).sort({ step: 1 }).lean();

      const ticketsByIncident = new Map();
      for (const ticket of tickets) {
        const key = ticket.incidentId.toString();
        if (!ticketsByIncident.has(key)) {
          ticketsByIncident.set(key, []);
        }
        ticketsByIncident.get(key).push(ticket);
      }

      const enriched = incidents
        .map((incident) => ({
          ...incident,
          tickets: ticketsByIncident.get(incident._id.toString()) || [],
        }))
        .sort((a, b) => {
          const rankDiff =
            (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0);
          if (rankDiff !== 0) return rankDiff;
          return new Date(b.createdAt) - new Date(a.createdAt);
        });

      return res.json({ incidents: enriched });
    } catch (err) {
      console.error('List incidents error:', err.message);
      return res.status(500).json({ error: 'Could not load incidents.' });
    }
  });

  router.post('/:id/verify', async (req, res) => {
    try {
      const result = await verifyIncident({
        incidentId: req.params.id,
        callerId: req.body?.callerId,
        answer: req.body?.answer,
      });

      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }

      if (typeof onIncidentUpdated === 'function' && result.incident?._id) {
        onIncidentUpdated({ incidentId: result.incident._id.toString() });
      }

      return res.json({
        verdict: result.verdict,
        incident: result.incident,
        tickets: result.tickets,
      });
    } catch (err) {
      console.error('Verify incident error:', err.message);
      return res.status(500).json({ error: 'Could not verify incident.' });
    }
  });

  return router;
}
