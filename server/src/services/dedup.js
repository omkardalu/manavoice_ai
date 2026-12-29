import { Incident } from '../models/Incident.js';

export const DEDUP_WINDOW_MS = 6 * 60 * 60 * 1000;

export const PRIORITY_RANK = {
  normal: 1,
  high: 2,
  critical: 3,
};

export const MOCK_ETA_BY_PRIORITY = {
  critical: 20,
  high: 45,
  normal: 90,
};

export function maxPriority(a, b) {
  const rankA = PRIORITY_RANK[a] ?? 0;
  const rankB = PRIORITY_RANK[b] ?? 0;
  return rankA >= rankB ? a : b;
}

export function getMockEtaMinutes(priority) {
  return MOCK_ETA_BY_PRIORITY[priority] ?? MOCK_ETA_BY_PRIORITY.normal;
}

export function makeActiveKey(type, feederId) {
  if (!type || !feederId) {
    return null;
  }
  return `${type}:${feederId}`;
}

export async function findActiveIncident(
  type,
  feederId,
  { now = new Date() } = {}
) {
  if (!type || !feederId) {
    return null;
  }

  const cutoff = new Date(now.getTime() - DEDUP_WINDOW_MS);

  return Incident.findOne({
    type,
    feederId,
    status: { $ne: 'verified' },
    createdAt: { $gte: cutoff },
  }).sort({ createdAt: -1 });
}

// Atomically adds the caller, recomputes households/priority/ETA in a single
// pipeline update so concurrent merges can never lose a reporter or lower a
// priority.
async function mergeIntoIncident({ incidentId, callerId, safetyWarned }) {
  const criticalCase = safetyWarned
    ? true
    : { $eq: ['$priority', 'critical'] };

  return Incident.findOneAndUpdate(
    { _id: incidentId },
    [
      {
        $set: {
          reporters: {
            $setUnion: [{ $ifNull: ['$reporters', []] }, [callerId]],
          },
        },
      },
      {
        $set: {
          households: { $size: '$reporters' },
          priority: {
            $switch: {
              branches: [
                { case: criticalCase, then: 'critical' },
                {
                  case: {
                    $or: [
                      { $eq: ['$priority', 'high'] },
                      { $gte: [{ $size: '$reporters' }, 3] },
                    ],
                  },
                  then: 'high',
                },
              ],
              default: 'normal',
            },
          },
        },
      },
      {
        $set: {
          etaMinutes: {
            $switch: {
              branches: [
                { case: { $eq: ['$priority', 'critical'] }, then: 20 },
                { case: { $eq: ['$priority', 'high'] }, then: 45 },
              ],
              default: 90,
            },
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true }
  );
}

export async function createOrMergeIncident({
  type,
  landmark,
  callerId,
  safetyWarned = false,
  now = new Date(),
}) {
  const existing = await findActiveIncident(type, landmark.feederId, { now });

  if (existing) {
    const incident = await mergeIntoIncident({
      incidentId: existing._id,
      callerId,
      safetyWarned,
    });
    return { incident: incident || existing, merged: true };
  }

  const priority = safetyWarned ? 'critical' : 'normal';
  const etaMinutes = getMockEtaMinutes(priority);
  const activeKey = makeActiveKey(type, landmark.feederId);
  const cutoff = new Date(now.getTime() - DEDUP_WINDOW_MS);

  const newIncident = {
    type,
    landmarkId: landmark._id,
    landmarkText: landmark.name,
    feederId: landmark.feederId,
    ward: landmark.ward,
    waterZone: landmark.waterZone,
    reporters: [callerId],
    households: 1,
    priority,
    status: 'open',
    etaMinutes,
    activeKey,
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const incident = await Incident.create(newIncident);
      return { incident, merged: false };
    } catch (err) {
      if (err?.code !== 11000) {
        throw err;
      }

      const holder = await Incident.findOne({ activeKey });
      if (!holder) {
        continue;
      }

      if (holder.status !== 'verified' && holder.createdAt >= cutoff) {
        const incident = await mergeIntoIncident({
          incidentId: holder._id,
          callerId,
          safetyWarned,
        });
        return { incident: incident || holder, merged: true };
      }

      // Stale (> 6h) or verified holder: release the key and retry creation.
      await Incident.updateOne(
        { _id: holder._id, activeKey },
        { $set: { activeKey: null } }
      );
    }
  }

  const incident = await Incident.create(newIncident);
  return { incident, merged: false };
}
