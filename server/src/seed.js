import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { Incident } from './models/Incident.js';
import { Landmark } from './models/Landmark.js';
import { Session } from './models/Session.js';
import { Ticket } from './models/Ticket.js';
import { getMockEtaMinutes, makeActiveKey } from './services/dedup.js';
import { createTicketsForIncident } from './services/dispatch.js';

export const LANDMARKS = [
  {
    name: 'Duvvada Railway Gate',
    aliases: [
      'duvvada railway gate',
      'duvvada gate',
      'duvvada lc',
      'duvvada rail gate',
      'దువ్వాడ రైల్వే గేట్',
      'దువ్వాడ గేట్',
    ],
    feederId: 'MOCK-FDR-DV01',
    ward: 'MOCK-WARD-65',
    waterZone: 'MOCK-WZ-WEST-01',
  },
  {
    name: 'Auto Nagar Signal',
    aliases: [
      'auto nagar signal',
      'autonagar signal',
      'auto nagar',
      'autonagar',
      'ఆటో నగర్ సిగ్నల్',
      'ఆటోనగర్',
    ],
    feederId: 'MOCK-FDR-AN02',
    ward: 'MOCK-WARD-66',
    waterZone: 'MOCK-WZ-WEST-02',
  },
  {
    name: 'Gajuwaka Junction',
    aliases: [
      'gajuwaka junction',
      'gajuwaka',
      'gajuwaka centre',
      'gajuwaka center',
      'old gajuwaka',
      'గాజువాక',
      'గాజువాక జంక్షన్',
    ],
    feederId: 'MOCK-FDR-GJ03',
    ward: 'MOCK-WARD-64',
    waterZone: 'MOCK-WZ-WEST-03',
  },
  {
    name: 'Kurmannapalem Junction',
    aliases: [
      'kurmannapalem junction',
      'kurmannapalem',
      'kurmanapalem',
      'కూర్మన్నపాలెం',
    ],
    feederId: 'MOCK-FDR-KP04',
    ward: 'MOCK-WARD-67',
    waterZone: 'MOCK-WZ-WEST-04',
  },
  {
    name: 'Sheela Nagar Signal',
    aliases: [
      'sheela nagar signal',
      'sheela nagar',
      'sheelanagar',
      'శీలా నగర్',
    ],
    feederId: 'MOCK-FDR-SN05',
    ward: 'MOCK-WARD-59',
    waterZone: 'MOCK-WZ-WEST-05',
  },
  {
    name: 'NAD Kotha Road Junction',
    aliases: [
      'nad junction',
      'nad kotha road',
      'nad',
      'ఎన్ ఏ డి జంక్షన్',
      'నాడ్',
    ],
    feederId: 'MOCK-FDR-ND06',
    ward: 'MOCK-WARD-58',
    waterZone: 'MOCK-WZ-CENT-01',
  },
  {
    name: 'Maddilapalem Bus Stand',
    aliases: [
      'maddilapalem bus stand',
      'maddilapalem',
      'maddilapalem junction',
      'మద్దిలపాలెం',
    ],
    feederId: 'MOCK-FDR-MP07',
    ward: 'MOCK-WARD-22',
    waterZone: 'MOCK-WZ-EAST-01',
  },
  {
    name: 'MVP Colony Sector 4',
    aliases: [
      'mvp colony',
      'mvp sector 4',
      'mvp',
      'ఎంవిపి కాలనీ',
    ],
    feederId: 'MOCK-FDR-MV08',
    ward: 'MOCK-WARD-18',
    waterZone: 'MOCK-WZ-EAST-02',
  },
  {
    name: 'Dwaraka Nagar Bus Complex',
    aliases: [
      'dwaraka nagar',
      'rtc complex',
      'dwaraka bus complex',
      'dwarka nagar',
      'ద్వారకా నగర్',
    ],
    feederId: 'MOCK-FDR-DN09',
    ward: 'MOCK-WARD-25',
    waterZone: 'MOCK-WZ-CENT-02',
  },
  {
    name: 'Jagadamba Junction',
    aliases: [
      'jagadamba junction',
      'jagadamba centre',
      'jagadamba',
      'జగదాంబ జంక్షన్',
      'జగదాంబ',
    ],
    feederId: 'MOCK-FDR-JG10',
    ward: 'MOCK-WARD-31',
    waterZone: 'MOCK-WZ-SOUTH-01',
  },
  {
    name: 'Pendurthi Railway Station',
    aliases: [
      'pendurthi railway station',
      'pendurthi station',
      'pendurthi',
      'పెందుర్తి',
    ],
    feederId: 'MOCK-FDR-PD11',
    ward: 'MOCK-WARD-73',
    waterZone: 'MOCK-WZ-NORTH-01',
  },
  {
    name: 'Siripuram Junction',
    aliases: [
      'siripuram junction',
      'siripuram',
      'siripuram circle',
      'సిరిపురం',
    ],
    feederId: 'MOCK-FDR-SP12',
    ward: 'MOCK-WARD-21',
    waterZone: 'MOCK-WZ-EAST-03',
  },
];

export async function seedLandmarks() {
  for (const item of LANDMARKS) {
    await Landmark.findOneAndUpdate(
      { name: item.name },
      { $set: item },
      { upsert: true, returnDocument: 'after' }
    );
  }
  return LANDMARKS.length;
}

const DEMO_DB_PATTERN = /demo|test|dev|sample|local/i;

export async function resetDemoData({
  confirm = false,
  force = false,
  dbName,
} = {}) {
  if (!confirm) {
    throw new Error(
      'Refusing to reset database without --confirm. Run: npm --prefix server run seed:reset -- --confirm'
    );
  }

  const name = dbName ?? mongoose.connection?.name ?? '';
  if (!force && !DEMO_DB_PATTERN.test(name)) {
    throw new Error(
      `Refusing to reset non-demo database "${name || 'unknown'}". Use a database named with demo/test/dev, or pass --force only if you are sure.`
    );
  }

  await Promise.all([
    Ticket.deleteMany({}),
    Incident.deleteMany({}),
    Session.deleteMany({}),
    Landmark.deleteMany({}),
  ]);

  const landmarkCount = await seedLandmarks();

  const duvvada = await Landmark.findOne({ name: 'Duvvada Railway Gate' });
  const gajuwaka = await Landmark.findOne({ name: 'Gajuwaka Junction' });
  const mvp = await Landmark.findOne({ name: 'MVP Colony Sector 4' });

  const demoSpecs = [
    {
      type: 'live_wire_water',
      landmark: duvvada,
      reporters: ['demo-caller-1', 'demo-caller-2'],
      priority: 'critical',
      status: 'open',
    },
    {
      type: 'power_outage',
      landmark: gajuwaka,
      reporters: ['demo-caller-3', 'demo-caller-4', 'demo-caller-5'],
      priority: 'high',
      status: 'open',
    },
    {
      type: 'water_leak',
      landmark: mvp,
      reporters: ['demo-caller-6'],
      priority: 'normal',
      status: 'awaiting_verification',
      markAllDone: true,
    },
  ];

  let incidentCount = 0;
  for (const spec of demoSpecs) {
    if (!spec.landmark) continue;
    const incident = await Incident.create({
      type: spec.type,
      landmarkId: spec.landmark._id,
      landmarkText: spec.landmark.name,
      feederId: spec.landmark.feederId,
      ward: spec.landmark.ward,
      waterZone: spec.landmark.waterZone,
      reporters: spec.reporters,
      households: spec.reporters.length,
      priority: spec.priority,
      status: spec.status,
      etaMinutes: getMockEtaMinutes(spec.priority),
      activeKey: makeActiveKey(spec.type, spec.landmark.feederId),
    });
    const tickets = await createTicketsForIncident(incident);
    if (spec.markAllDone) {
      for (const ticket of tickets) {
        ticket.status = 'done';
        await ticket.save();
      }
    }
    incidentCount += 1;
  }

  return {
    landmarks: landmarkCount,
    incidents: incidentCount,
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const wantsReset = process.argv.includes('--reset');
  const confirmed = process.argv.includes('--confirm');
  const force = process.argv.includes('--force');

  if (wantsReset && !confirmed) {
    console.error(
      'Refusing to run seed:reset without --confirm. Run: npm --prefix server run seed:reset -- --confirm'
    );
    process.exit(1);
  }

  connectDb(config.mongodbUri)
    .then(async () => {
      if (wantsReset) {
        const summary = await resetDemoData({ confirm: true, force });
        console.log(
          `Demo reset complete: ${summary.landmarks} mock landmarks, ${summary.incidents} demo incidents.`
        );
      } else {
        const count = await seedLandmarks();
        console.log(`Seeded ${count} mock Visakhapatnam landmarks.`);
      }
    })
    .catch((err) => {
      console.error('Seed failed:', err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await disconnectDb();
    });
}
