import { Incident } from '../models/Incident.js';
import { syncTicketsForIncident } from './dispatch.js';
import {
  deriveSituationFromLegacy,
  effectiveSituation,
  emptySituation,
  isElectricalDanger,
  isLifeDanger,
  mergeSituation,
  situationsOverlap,
} from './situation.js';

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
    locationStatus: { $ne: 'needs_review' },
    createdAt: { $gte: cutoff },
  }).sort({ createdAt: -1 });
}

// Atomically adds the caller, recomputes households/priority/ETA in a single
// pipeline update so concurrent merges can never lose a reporter or lower a
// priority.
export async function mergeIntoIncident({ incidentId, callerId, safetyWarned }) {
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

export const GEO_DEDUP_RADIUS_M = 200;
const EARTH_RADIUS_M = 6_371_000;

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

function locationMatches(candidate, landmark, geo, radiusMeters) {
  if (landmark) {
    if (
      candidate.feederId &&
      landmark.feederId &&
      candidate.feederId === landmark.feederId
    ) {
      return true;
    }
    if (
      candidate.landmarkId &&
      landmark._id &&
      String(candidate.landmarkId) === String(landmark._id)
    ) {
      return true;
    }
  }
  if (
    geo &&
    Number.isFinite(geo.lat) &&
    Number.isFinite(geo.lng) &&
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng)
  ) {
    return (
      distanceMeters(geo.lat, geo.lng, candidate.lat, candidate.lng) <=
      radiusMeters
    );
  }
  return false;
}

export async function findMatchingActiveIncident({
  landmark = null,
  geo = null,
  situation,
  now = new Date(),
  radiusMeters = GEO_DEDUP_RADIUS_M,
}) {
  const cutoff = new Date(now.getTime() - DEDUP_WINDOW_MS);
  const candidates = await Incident.find({
    status: { $ne: 'verified' },
    locationStatus: { $ne: 'needs_review' },
    createdAt: { $gte: cutoff },
  }).sort({ createdAt: -1 });

  for (const candidate of candidates) {
    if (!locationMatches(candidate, landmark, geo, radiusMeters)) continue;
    const candidateSituation =
      candidate.situation || deriveSituationFromLegacy(candidate.type);
    if (situationsOverlap(candidateSituation, situation)) {
      return candidate;
    }
  }
  return null;
}

export async function findNearbyActiveIncident(
  type,
  lat,
  lng,
  { now = new Date(), radiusMeters = GEO_DEDUP_RADIUS_M } = {}
) {
  if (!type || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  const cutoff = new Date(now.getTime() - DEDUP_WINDOW_MS);
  const candidates = await Incident.find({
    type,
    status: { $ne: 'verified' },
    locationStatus: { $ne: 'needs_review' },
    createdAt: { $gte: cutoff },
    lat: { $ne: null },
    lng: { $ne: null },
  });
  let best = null;
  let bestDistance = Infinity;
  for (const incident of candidates) {
    const distance = distanceMeters(lat, lng, incident.lat, incident.lng);
    if (distance <= radiusMeters && distance < bestDistance) {
      best = incident;
      bestDistance = distance;
    }
  }
  return best;
}

function makeGeoActiveKey(type, lat, lng) {
  if (!type || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return `geo:${type}:${lat.toFixed(3)}:${lng.toFixed(3)}`;
}

async function mergeSituationInto({
  holder,
  incomingSituation,
  callerId,
  lifeDanger,
}) {
  const holderSituation =
    holder.situation || deriveSituationFromLegacy(holder.type);
  const mergedSituation = mergeSituation(holderSituation, incomingSituation);
  const electricalDangerRaised =
    isElectricalDanger(effectiveSituation(mergedSituation)) &&
    !isElectricalDanger(effectiveSituation(holderSituation));

  const updated = await mergeIntoIncident({
    incidentId: holder._id,
    callerId,
    safetyWarned: lifeDanger,
  });
  const incident = updated || holder;
  incident.situation = mergedSituation;
  if (lifeDanger) {
    incident.priority = 'critical';
    incident.etaMinutes = getMockEtaMinutes('critical');
  }
  await incident.save();
  await syncTicketsForIncident(incident, { electricalDangerRaised });
  return { incident, merged: true };
}

export async function createOrMergeSituationIncident({
  type,
  landmark = null,
  geo = null,
  landmarkText = '',
  callerId,
  safetyWarned = false,
  situation,
  now = new Date(),
}) {
  const incoming = mergeSituation(emptySituation(), situation || {});
  const lifeDanger = Boolean(safetyWarned || isLifeDanger(incoming));

  const existing = await findMatchingActiveIncident({
    landmark,
    geo,
    situation: incoming,
    now,
  });

  if (existing) {
    return mergeSituationInto({
      holder: existing,
      incomingSituation: incoming,
      callerId,
      lifeDanger,
    });
  }

  const priority = lifeDanger ? 'critical' : 'normal';
  const activeKey = landmark
    ? makeActiveKey(type, landmark.feederId)
    : geo
      ? makeGeoActiveKey(type, geo.lat, geo.lng)
      : null;

  const newIncident = {
    type,
    landmarkId: landmark?._id || null,
    landmarkText: landmark?.name || landmarkText || '',
    feederId: landmark?.feederId || null,
    ward: landmark?.ward || null,
    waterZone: landmark?.waterZone || null,
    locationStatus: geo ? 'geocoded' : 'resolved',
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    reporters: [callerId],
    households: 1,
    priority,
    status: 'open',
    etaMinutes: getMockEtaMinutes(priority),
    activeKey,
    situation: incoming,
  };

  const cutoff = new Date(now.getTime() - DEDUP_WINDOW_MS);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const incident = await Incident.create(newIncident);
      await syncTicketsForIncident(incident);
      return { incident, merged: false };
    } catch (err) {
      if (err?.code !== 11000) {
        throw err;
      }
      const holder = await Incident.findOne({ activeKey });
      if (!holder) continue;

      if (holder.status !== 'verified' && holder.createdAt >= cutoff) {
        return mergeSituationInto({
          holder,
          incomingSituation: incoming,
          callerId,
          lifeDanger,
        });
      }

      await Incident.updateOne(
        { _id: holder._id, activeKey },
        { $set: { activeKey: null } }
      );
    }
  }

  const incident = await Incident.create(newIncident);
  await syncTicketsForIncident(incident);
  return { incident, merged: false };
}

export async function createOrMergeIncident({
  type,
  landmark,
  callerId,
  safetyWarned = false,
  now = new Date(),
}) {
  return createOrMergeSituationIncident({
    type,
    landmark,
    callerId,
    safetyWarned,
    situation: deriveSituationFromLegacy(type),
    now,
  });
}

export async function createOrMergeGeocodedIncident({
  type,
  lat,
  lng,
  landmarkText,
  callerId,
  safetyWarned = false,
  now = new Date(),
}) {
  return createOrMergeSituationIncident({
    type,
    geo: { lat, lng },
    landmarkText,
    callerId,
    safetyWarned,
    situation: deriveSituationFromLegacy(type),
    now,
  });
}

// needs_review incidents are never merged with anything: every unlocated
// report stays separate until a dispatcher assigns a real landmark.
export async function createNeedsReviewIncident({
  type,
  landmarkText,
  callerId,
  safetyWarned = false,
  situation = null,
}) {
  const priority = safetyWarned ? 'critical' : 'normal';
  const incident = await Incident.create({
    type,
    landmarkId: null,
    landmarkText,
    feederId: null,
    ward: null,
    waterZone: null,
    locationStatus: 'needs_review',
    lat: null,
    lng: null,
    reporters: [callerId],
    households: 1,
    priority,
    status: 'open',
    etaMinutes: getMockEtaMinutes(priority),
    activeKey: null,
    situation: situation || deriveSituationFromLegacy(type),
  });
  await syncTicketsForIncident(incident);
  return { incident, merged: false };
}
