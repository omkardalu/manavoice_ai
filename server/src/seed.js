import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { Landmark } from './models/Landmark.js';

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

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  connectDb(config.mongodbUri)
    .then(async () => {
      const count = await seedLandmarks();
      console.log(`Seeded ${count} mock Visakhapatnam landmarks.`);
    })
    .catch((err) => {
      console.error('Seed failed:', err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await disconnectDb();
    });
}
