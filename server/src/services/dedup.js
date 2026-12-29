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

export async function createOrMergeIncident({
  type,
  landmark,
  callerId,
  safetyWarned = false,
  now = new Date(),
}) {
  const existing = await findActiveIncident(type, landmark.feederId, { now });

  if (existing) {
    const reporters = Array.from(new Set([...(existing.reporters || []), callerId]));
    const households = reporters.length;

    let priority = existing.priority || 'normal';
    if (households >= 3) {
      priority = maxPriority(priority, 'high');
    }
    if (safetyWarned) {
      priority = maxPriority(priority, 'critical');
    }

    existing.reporters = reporters;
    existing.households = households;
    existing.priority = priority;
    existing.etaMinutes = getMockEtaMinutes(priority);
    await existing.save();

    return { incident: existing, merged: true };
  }

  const priority = safetyWarned ? 'critical' : 'normal';
  const etaMinutes = getMockEtaMinutes(priority);

  const incident = await Incident.create({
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
  });

  return { incident, merged: false };
}
