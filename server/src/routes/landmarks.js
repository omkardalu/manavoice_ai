import { Router } from 'express';
import { Landmark } from '../models/Landmark.js';

export function createLandmarksRouter() {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const landmarks = await Landmark.find({})
        .sort({ name: 1 })
        .select('name feederId ward waterZone')
        .lean();
      return res.json({ landmarks });
    } catch (err) {
      console.error('List landmarks error:', err.message);
      return res.status(500).json({ error: 'Could not load landmarks.' });
    }
  });

  return router;
}
