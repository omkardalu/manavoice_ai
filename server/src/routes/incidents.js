import { Router } from 'express';
import mongoose from 'mongoose';
import { Incident } from '../models/Incident.js';
import { Landmark } from '../models/Landmark.js';
import { Ticket } from '../models/Ticket.js';
import { PRIORITY_RANK, makeActiveKey } from '../services/dedup.js';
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

  router.patch('/:id/location', async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid incident ID.' });
      }

      const landmarkId = req.body?.landmarkId;
      if (!mongoose.Types.ObjectId.isValid(landmarkId)) {
        return res.status(400).json({ error: 'A valid landmarkId is required.' });
      }

      const [incident, landmark] = await Promise.all([
        Incident.findById(req.params.id),
        Landmark.findById(landmarkId),
      ]);

      if (!incident) {
        return res.status(404).json({ error: 'Incident not found.' });
      }
      if (!landmark) {
        return res.status(404).json({ error: 'Landmark not found.' });
      }

      incident.landmarkId = landmark._id;
      incident.landmarkText = landmark.name;
      incident.feederId = landmark.feederId;
      incident.ward = landmark.ward;
      incident.waterZone = landmark.waterZone;
      incident.locationStatus = 'resolved';

      if (incident.status !== 'verified') {
        incident.activeKey = makeActiveKey(incident.type, landmark.feederId);
      }

      try {
        await incident.save();
      } catch (err) {
        if (err?.code === 11000) {
          // Another active incident already holds this type + feeder key.
          incident.activeKey = null;
          await incident.save();
        } else {
          throw err;
        }
      }

      if (typeof onIncidentUpdated === 'function' && incident._id) {
        onIncidentUpdated({ incidentId: incident._id.toString() });
      }

      const tickets = await Ticket.find({ incidentId: incident._id })
        .sort({ step: 1 })
        .lean();

      return res.json({ incident, tickets });
    } catch (err) {
      console.error('Assign landmark error:', err.message);
      return res.status(500).json({ error: 'Could not update incident location.' });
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
