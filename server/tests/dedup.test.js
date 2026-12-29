import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Incident } from '../src/models/Incident.js';
import { Landmark } from '../src/models/Landmark.js';
import { seedLandmarks } from '../src/seed.js';
import {
  MOCK_ETA_BY_PRIORITY,
  findActiveIncident,
  getMockEtaMinutes,
  makeActiveKey,
  maxPriority,
  createOrMergeIncident,
} from '../src/services/dedup.js';

let mongoServer;
let duvvada;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Incident.syncIndexes();
});

beforeEach(async () => {
  await seedLandmarks();
  duvvada = await Landmark.findOne({ name: 'Duvvada Railway Gate' });
});

afterEach(async () => {
  await Promise.all([Incident.deleteMany({}), Landmark.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('dedup service', () => {
  it('provides mock ETA values by priority and never lowers priority', () => {
    expect(MOCK_ETA_BY_PRIORITY).toEqual({
      critical: 20,
      high: 45,
      normal: 90,
    });
    expect(getMockEtaMinutes('critical')).toBe(20);
    expect(getMockEtaMinutes('high')).toBe(45);
    expect(getMockEtaMinutes('normal')).toBe(90);

    expect(maxPriority('critical', 'normal')).toBe('critical');
    expect(maxPriority('critical', 'high')).toBe('critical');
    expect(maxPriority('high', 'normal')).toBe('high');
    expect(maxPriority('normal', 'high')).toBe('high');
  });

  it('finds only non-verified incidents of the same type and feeder within 6 hours', async () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const active = await Incident.create({
      type: 'power_outage',
      landmarkId: duvvada._id,
      landmarkText: duvvada.name,
      feederId: duvvada.feederId,
      reporters: ['c1'],
      status: 'open',
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    });
    await Incident.create({
      type: 'power_outage',
      landmarkId: duvvada._id,
      landmarkText: duvvada.name,
      feederId: duvvada.feederId,
      reporters: ['c2'],
      status: 'verified',
      createdAt: new Date(now.getTime() - 1 * 60 * 60 * 1000),
    });
    await Incident.create({
      type: 'water_leak',
      landmarkId: duvvada._id,
      landmarkText: duvvada.name,
      feederId: duvvada.feederId,
      reporters: ['c3'],
      status: 'open',
      createdAt: new Date(now.getTime() - 1 * 60 * 60 * 1000),
    });

    const found = await findActiveIncident('power_outage', duvvada.feederId, { now });
    expect(found).not.toBeNull();
    expect(found._id.toString()).toBe(active._id.toString());

    const staleNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const notFound = await findActiveIncident('power_outage', duvvada.feederId, {
      now: staleNow,
    });
    expect(notFound).toBeNull();
  });

  it('merges a second caller and ignores duplicate same caller count', async () => {
    const first = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'caller-A',
    });
    expect(first.merged).toBe(false);
    expect(first.incident.households).toBe(1);
    expect(first.incident.priority).toBe('normal');
    expect(first.incident.etaMinutes).toBe(90);

    // Same caller twice does not raise the count
    const repeat = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'caller-A',
    });
    expect(repeat.merged).toBe(true);
    expect(repeat.incident._id.toString()).toBe(first.incident._id.toString());
    expect(repeat.incident.households).toBe(1);
    expect(repeat.incident.reporters).toEqual(['caller-A']);

    // Second unique caller merges
    const second = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'caller-B',
    });
    expect(second.merged).toBe(true);
    expect(second.incident._id.toString()).toBe(first.incident._id.toString());
    expect(second.incident.households).toBe(2);
    expect(second.incident.priority).toBe('normal');
  });

  it('raises priority to high at 3+ unique reporters and never lowers critical', async () => {
    const first = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c1',
    });
    await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c2',
    });
    const third = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c3',
    });

    expect(third.incident._id.toString()).toBe(first.incident._id.toString());
    expect(third.incident.households).toBe(3);
    expect(third.incident.priority).toBe('high');
    expect(third.incident.etaMinutes).toBe(45);

    // Upgrade to critical via safety warning
    const critical = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c4',
      safetyWarned: true,
    });
    expect(critical.incident.priority).toBe('critical');
    expect(critical.incident.etaMinutes).toBe(20);

    // Next normal caller never lowers critical
    const fifth = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c5',
      safetyWarned: false,
    });
    expect(fifth.incident.priority).toBe('critical');
    expect(fifth.incident.etaMinutes).toBe(20);
    expect(fifth.incident.households).toBe(5);
  });

  it('creates a new incident when the type is different on the same feeder', async () => {
    const power = await createOrMergeIncident({
      type: 'power_outage',
      landmark: duvvada,
      callerId: 'c1',
    });
    const water = await createOrMergeIncident({
      type: 'water_leak',
      landmark: duvvada,
      callerId: 'c2',
    });

    expect(water.merged).toBe(false);
    expect(water.incident._id.toString()).not.toBe(power.incident._id.toString());
    expect(await Incident.countDocuments()).toBe(2);
  });

  it('creates a single incident and counts every reporter when callers race concurrently', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        createOrMergeIncident({
          type: 'power_outage',
          landmark: duvvada,
          callerId: `race-${i}`,
        })
      )
    );

    const ids = new Set(results.map((r) => r.incident._id.toString()));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.merged === false)).toHaveLength(1);
    expect(
      await Incident.countDocuments({ type: 'power_outage', feederId: duvvada.feederId })
    ).toBe(1);

    const merged = await Incident.findById([...ids][0]);
    expect(merged.households).toBe(5);
    expect([...merged.reporters].sort()).toEqual([
      'race-0',
      'race-1',
      'race-2',
      'race-3',
      'race-4',
    ]);
    expect(merged.priority).toBe('high');
    expect(merged.etaMinutes).toBe(45);
  });

  it('starts a new incident after 6 hours even if an old open incident still holds the active key', async () => {
    const sevenHoursAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
    const old = await Incident.create({
      type: 'water_leak',
      landmarkId: duvvada._id,
      landmarkText: duvvada.name,
      feederId: duvvada.feederId,
      reporters: ['old-caller'],
      status: 'open',
      activeKey: makeActiveKey('water_leak', duvvada.feederId),
    });
    await Incident.collection.updateOne(
      { _id: old._id },
      { $set: { createdAt: sevenHoursAgo } }
    );

    const fresh = await createOrMergeIncident({
      type: 'water_leak',
      landmark: duvvada,
      callerId: 'new-caller',
    });

    expect(fresh.merged).toBe(false);
    expect(fresh.incident._id.toString()).not.toBe(old._id.toString());
    expect(fresh.incident.activeKey).toBe(
      makeActiveKey('water_leak', duvvada.feederId)
    );
    const oldAfter = await Incident.findById(old._id);
    expect(oldAfter.activeKey).toBeNull();
  });
});
