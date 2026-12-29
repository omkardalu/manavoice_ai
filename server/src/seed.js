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
      'duvvada',
      'దువ్వాడ రైల్వే గేట్',
      'దువ్వాడ గేట్',
      'దువ్వాడ',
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
  {
    name: 'Akkayyapalem',
    aliases: [
      'akkayyapalem',
      'akkayapalem',
      'akkayyapalem junction',
      'akkayya palem',
      'అక్కయ్యపాలెం',
    ],
    feederId: 'MOCK-FDR-AK13',
    ward: 'MOCK-WARD-26',
    waterZone: 'MOCK-WZ-CENT-03',
  },
  {
    name: 'Madhurawada',
    aliases: [
      'madhurawada',
      'madhuravada',
      'madhurawada junction',
      'madhurawada it park',
      'మధురవాడ',
    ],
    feederId: 'MOCK-FDR-MD14',
    ward: 'MOCK-WARD-03',
    waterZone: 'MOCK-WZ-NORTH-02',
  },
  {
    name: 'Malkapuram',
    aliases: ['malkapuram', 'malkapuram junction', 'మల్కాపురం'],
    feederId: 'MOCK-FDR-ML15',
    ward: 'MOCK-WARD-55',
    waterZone: 'MOCK-WZ-SOUTH-02',
  },
  {
    name: 'Simhachalam',
    aliases: [
      'simhachalam',
      'simhachalam temple',
      'simhachalam railway station',
      'simhachalam depot',
      'సింహాచలం',
    ],
    feederId: 'MOCK-FDR-SH16',
    ward: 'MOCK-WARD-11',
    waterZone: 'MOCK-WZ-NORTH-03',
  },
  {
    name: 'Seethammadhara',
    aliases: [
      'seethammadhara',
      'sithammadhara',
      'seethammadhara junction',
      'seethammadhara north extension',
      'సీతమ్మధార',
    ],
    feederId: 'MOCK-FDR-SM17',
    ward: 'MOCK-WARD-20',
    waterZone: 'MOCK-WZ-EAST-04',
  },
  {
    name: 'Kancharapalem',
    aliases: [
      'kancharapalem',
      'kancharapalem railway station',
      'kancharapalem junction',
      'కంచరపాలెం',
    ],
    feederId: 'MOCK-FDR-KC18',
    ward: 'MOCK-WARD-40',
    waterZone: 'MOCK-WZ-CENT-04',
  },
  {
    name: 'Dabagardens',
    aliases: [
      'dabagardens',
      'daba gardens',
      'dabagardens junction',
      'డాబాగార్డెన్స్',
    ],
    feederId: 'MOCK-FDR-DB19',
    ward: 'MOCK-WARD-27',
    waterZone: 'MOCK-WZ-CENT-05',
  },
  {
    name: 'Gopalapatnam',
    aliases: [
      'gopalapatnam',
      'gopalapatnam junction',
      'gopalapatnam railway station',
      'గోపాలపట్నం',
    ],
    feederId: 'MOCK-FDR-GP20',
    ward: 'MOCK-WARD-09',
    waterZone: 'MOCK-WZ-NORTH-04',
  },
  {
    name: 'Bheemili',
    aliases: [
      'bheemili',
      'bheemunipatnam',
      'bhimili',
      'bheemili beach',
      'భీమిలి',
    ],
    feederId: 'MOCK-FDR-BH21',
    ward: 'MOCK-WARD-01',
    waterZone: 'MOCK-WZ-NORTH-05',
  },
  {
    name: 'Anakapalle',
    aliases: [
      'anakapalle',
      'anakapalli',
      'anakapalle bus stand',
      'anakapalle railway station',
      'అనకాపల్లి',
    ],
    feederId: 'MOCK-FDR-AP22',
    ward: 'MOCK-WARD-74',
    waterZone: 'MOCK-WZ-WEST-06',
  },
  {
    name: 'Narsipatnam',
    aliases: ['narsipatnam', 'narsipatnam bus stand', 'నర్సీపట్నం'],
    feederId: 'MOCK-FDR-NP23',
    ward: 'MOCK-WARD-78',
    waterZone: 'MOCK-WZ-WEST-07',
  },
  {
    name: 'Rushikonda',
    aliases: [
      'rushikonda',
      'rushikonda beach',
      'rushikonda hill',
      'రుషికొండ',
    ],
    feederId: 'MOCK-FDR-RK24',
    ward: 'MOCK-WARD-04',
    waterZone: 'MOCK-WZ-NORTH-06',
  },
  {
    name: 'GITAM University',
    aliases: [
      'gitam',
      'gitam university',
      'gitam college',
      'gitam nagar',
      'గీతం యూనివర్సిటీ',
    ],
    feederId: 'MOCK-FDR-GT25',
    ward: 'MOCK-WARD-04',
    waterZone: 'MOCK-WZ-NORTH-07',
  },
  {
    name: 'Andhra University',
    aliases: [
      'andhra university',
      'au college',
      'au engineering college',
      'andhra university gate',
      'ఆంధ్రా యూనివర్సిటీ',
    ],
    feederId: 'MOCK-FDR-AU26',
    ward: 'MOCK-WARD-30',
    waterZone: 'MOCK-WZ-SOUTH-03',
  },
  {
    name: 'RK Beach',
    aliases: [
      'rk beach',
      'r k beach',
      'ramakrishna beach',
      'ఆర్‌కే బీచ్',
      'ఆర్కే బీచ్',
    ],
    feederId: 'MOCK-FDR-RB27',
    ward: 'MOCK-WARD-28',
    waterZone: 'MOCK-WZ-SOUTH-04',
  },
  {
    name: 'Kailasagiri',
    aliases: ['kailasagiri', 'kailashgiri', 'kailasagiri hill', 'కైలాసగిరి'],
    feederId: 'MOCK-FDR-KG28',
    ward: 'MOCK-WARD-05',
    waterZone: 'MOCK-WZ-NORTH-08',
  },
  {
    name: 'Tenneti Park',
    aliases: ['tenneti park', 'తెన్నేటి పార్క్'],
    feederId: 'MOCK-FDR-TP29',
    ward: 'MOCK-WARD-05',
    waterZone: 'MOCK-WZ-NORTH-09',
  },
  {
    name: 'Vepagunta',
    aliases: ['vepagunta', 'vepagunta junction', 'వేపగుంట'],
    feederId: 'MOCK-FDR-VP30',
    ward: 'MOCK-WARD-10',
    waterZone: 'MOCK-WZ-NORTH-10',
  },
  {
    name: 'Kommadi',
    aliases: ['kommadi', 'kommadi junction', 'కొమ్మాది'],
    feederId: 'MOCK-FDR-KM31',
    ward: 'MOCK-WARD-02',
    waterZone: 'MOCK-WZ-NORTH-11',
  },
  {
    name: 'Marikavalasa',
    aliases: ['marikavalasa', 'marikavalasa junction', 'మారికవలస'],
    feederId: 'MOCK-FDR-MR32',
    ward: 'MOCK-WARD-06',
    waterZone: 'MOCK-WZ-NORTH-12',
  },
  {
    name: 'Parawada',
    aliases: ['parawada', 'parawada junction', 'పరవాడ'],
    feederId: 'MOCK-FDR-PW33',
    ward: 'MOCK-WARD-75',
    waterZone: 'MOCK-WZ-WEST-08',
  },
  {
    name: 'Atchutapuram',
    aliases: [
      'atchutapuram',
      'achutapuram',
      'atchutapuram junction',
      'అచ్చుతాపురం',
    ],
    feederId: 'MOCK-FDR-AT34',
    ward: 'MOCK-WARD-76',
    waterZone: 'MOCK-WZ-WEST-09',
  },
  {
    name: 'Sabbavaram',
    aliases: ['sabbavaram', 'sabbavaram junction', 'సబ్బవరం'],
    feederId: 'MOCK-FDR-SB35',
    ward: 'MOCK-WARD-77',
    waterZone: 'MOCK-WZ-WEST-10',
  },
  {
    name: 'Tagarapuvalasa',
    aliases: ['tagarapuvalasa', 'tagarapuvalasa junction', 'తగరపువలస'],
    feederId: 'MOCK-FDR-TG36',
    ward: 'MOCK-WARD-79',
    waterZone: 'MOCK-WZ-NORTH-13',
  },
  {
    name: 'Padmanabham',
    aliases: ['padmanabham', 'పద్మనాభం'],
    feederId: 'MOCK-FDR-PM37',
    ward: 'MOCK-WARD-80',
    waterZone: 'MOCK-WZ-NORTH-14',
  },
  {
    name: 'Chodavaram',
    aliases: ['chodavaram', 'చోడవరం'],
    feederId: 'MOCK-FDR-CD38',
    ward: 'MOCK-WARD-81',
    waterZone: 'MOCK-WZ-NORTH-15',
  },
  {
    name: 'Kothavalasa',
    aliases: ['kothavalasa', 'kothavalasa junction', 'కొత్తవలస'],
    feederId: 'MOCK-FDR-KV39',
    ward: 'MOCK-WARD-82',
    waterZone: 'MOCK-WZ-NORTH-16',
  },
  {
    name: 'Scindia',
    aliases: ['scindia', 'scindia shipyard', 'సిండియా'],
    feederId: 'MOCK-FDR-SC40',
    ward: 'MOCK-WARD-50',
    waterZone: 'MOCK-WZ-SOUTH-05',
  },
  {
    name: 'Visakhapatnam Harbour',
    aliases: [
      'visakhapatnam harbour',
      'vizag harbour',
      'harbour area',
      'హార్బర్',
    ],
    feederId: 'MOCK-FDR-HB41',
    ward: 'MOCK-WARD-49',
    waterZone: 'MOCK-WZ-SOUTH-06',
  },
  {
    name: 'New Gajuwaka',
    aliases: ['new gajuwaka', 'కొత్త గాజువాక'],
    feederId: 'MOCK-FDR-NG42',
    ward: 'MOCK-WARD-64',
    waterZone: 'MOCK-WZ-WEST-11',
  },
  {
    name: 'Vizag Steel Plant',
    aliases: [
      'vizag steel plant',
      'visakhapatnam steel plant',
      'steel plant',
      'rinh',
      'విశాఖ స్టీల్ ప్లాంట్',
    ],
    feederId: 'MOCK-FDR-SP43',
    ward: 'MOCK-WARD-68',
    waterZone: 'MOCK-WZ-WEST-12',
  },
  {
    name: 'Ukkunagaram',
    aliases: [
      'ukkunagaram',
      'ukku nagaram',
      'ukkunagaram township',
      'ఉక్కునగరం',
    ],
    feederId: 'MOCK-FDR-UK44',
    ward: 'MOCK-WARD-69',
    waterZone: 'MOCK-WZ-WEST-13',
  },
  {
    name: 'Pedagantyada',
    aliases: ['pedagantyada', 'peda gantyada', 'పెదగంట్యాడ'],
    feederId: 'MOCK-FDR-PG45',
    ward: 'MOCK-WARD-70',
    waterZone: 'MOCK-WZ-WEST-14',
  },
  {
    name: 'Sriharipuram',
    aliases: ['sriharipuram', 'sri hari puram', 'శ్రీహరిపురం'],
    feederId: 'MOCK-FDR-SR46',
    ward: 'MOCK-WARD-54',
    waterZone: 'MOCK-WZ-SOUTH-07',
  },
  {
    name: 'Mindi',
    aliases: ['mindi', 'mindi junction', 'మిండి'],
    feederId: 'MOCK-FDR-MN47',
    ward: 'MOCK-WARD-56',
    waterZone: 'MOCK-WZ-WEST-15',
  },
  {
    name: 'Birla Junction',
    aliases: ['birla junction', 'birla temple', 'బిర్లా జంక్షన్'],
    feederId: 'MOCK-FDR-BJ48',
    ward: 'MOCK-WARD-44',
    waterZone: 'MOCK-WZ-SOUTH-08',
  },
  {
    name: 'Railway New Colony',
    aliases: ['railway new colony', 'railway colony', 'రైల్వే న్యూ కాలనీ'],
    feederId: 'MOCK-FDR-RC49',
    ward: 'MOCK-WARD-45',
    waterZone: 'MOCK-WZ-CENT-06',
  },
  {
    name: 'Suryabaugh',
    aliases: ['suryabaugh', 'surya bagh', 'సూర్యబాగ్'],
    feederId: 'MOCK-FDR-SY50',
    ward: 'MOCK-WARD-46',
    waterZone: 'MOCK-WZ-CENT-07',
  },
  {
    name: 'Dondaparthy',
    aliases: ['dondaparthy', 'dondaparthy junction', 'దొండపర్తి'],
    feederId: 'MOCK-FDR-DD51',
    ward: 'MOCK-WARD-47',
    waterZone: 'MOCK-WZ-CENT-08',
  },
  {
    name: 'CBM Compound',
    aliases: ['cbm compound', 'cbm compound road', 'సీబీఎం కాంపౌండ్'],
    feederId: 'MOCK-FDR-CB52',
    ward: 'MOCK-WARD-32',
    waterZone: 'MOCK-WZ-SOUTH-09',
  },
  {
    name: 'Ram Nagar',
    aliases: ['ram nagar', 'ramnagar', 'రాం నగర్'],
    feederId: 'MOCK-FDR-RN53',
    ward: 'MOCK-WARD-33',
    waterZone: 'MOCK-WZ-SOUTH-10',
  },
  {
    name: 'Resapuvanipalem',
    aliases: [
      'resapuvanipalem',
      'resapuvanipalem junction',
      'రేసపువానిపాలెం',
    ],
    feederId: 'MOCK-FDR-RV54',
    ward: 'MOCK-WARD-23',
    waterZone: 'MOCK-WZ-EAST-05',
  },
  {
    name: 'Muralinagar',
    aliases: ['muralinagar', 'murali nagar', 'మురళీనగర్'],
    feederId: 'MOCK-FDR-MU55',
    ward: 'MOCK-WARD-19',
    waterZone: 'MOCK-WZ-EAST-06',
  },
  {
    name: 'Chinna Waltair',
    aliases: ['chinna waltair', 'chinna waltair road', 'చిన్న వాల్టేర్'],
    feederId: 'MOCK-FDR-CW56',
    ward: 'MOCK-WARD-29',
    waterZone: 'MOCK-WZ-SOUTH-11',
  },
  {
    name: 'Pandurangapuram',
    aliases: ['pandurangapuram', 'పాండురంగాపురం'],
    feederId: 'MOCK-FDR-PD57',
    ward: 'MOCK-WARD-29',
    waterZone: 'MOCK-WZ-SOUTH-12',
  },
  {
    name: 'Hanumanthawaka',
    aliases: [
      'hanumanthawaka',
      'hanumanthavaka',
      'hanumanthawaka junction',
      'హనుమంతవాక',
    ],
    feederId: 'MOCK-FDR-HW58',
    ward: 'MOCK-WARD-07',
    waterZone: 'MOCK-WZ-NORTH-17',
  },
  {
    name: 'Isukathota',
    aliases: ['isukathota', 'isukathota junction', 'ఇసుకతోట'],
    feederId: 'MOCK-FDR-IS59',
    ward: 'MOCK-WARD-24',
    waterZone: 'MOCK-WZ-EAST-07',
  },
  {
    name: 'Gnanapuram',
    aliases: ['gnanapuram', 'జ్ఞానపురం'],
    feederId: 'MOCK-FDR-GN60',
    ward: 'MOCK-WARD-42',
    waterZone: 'MOCK-WZ-SOUTH-13',
  },
  {
    name: 'Prahladapuram',
    aliases: ['prahladapuram', 'ప్రహ్లాదపురం'],
    feederId: 'MOCK-FDR-PR61',
    ward: 'MOCK-WARD-43',
    waterZone: 'MOCK-WZ-SOUTH-14',
  },
  {
    name: 'NSTL',
    aliases: [
      'nstl',
      'nstl colony',
      'naval science and technological laboratory',
      'ఎన్ఎస్టీఎల్',
    ],
    feederId: 'MOCK-FDR-NS62',
    ward: 'MOCK-WARD-57',
    waterZone: 'MOCK-WZ-SOUTH-15',
  },
  {
    name: 'Marripalem',
    aliases: ['marripalem', 'marripalem junction', 'మర్రిపాలెం'],
    feederId: 'MOCK-FDR-MP63',
    ward: 'MOCK-WARD-12',
    waterZone: 'MOCK-WZ-NORTH-18',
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
