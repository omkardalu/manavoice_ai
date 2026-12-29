// Department directory. Helpline numbers are verified against official sources
// where reachable; each entry records its source and verification status.
export const GVMC_CALL_CENTRE = '1800-4250-0009';
export const GENERAL_EMERGENCY = '112';

export const DEPARTMENT_SOURCES = {
  gvmc: {
    url: 'https://gvmc.gov.in/',
    note: 'GVMC header displays call centre number 180042500009.',
    verified: true,
    checkedOn: '2026-12-30',
  },
  lpg1906: {
    url: 'https://www.hindustanpetroleum.com/',
    note: 'HPCL homepage image alt text "emergency-helpline-dial-1906".',
    verified: true,
    checkedOn: '2026-12-30',
  },
  apepdcl: {
    url: 'https://www.apepdcl.in/',
    note: 'Official APEPDCL site unreachable from build environment on 2026-12-30; 1912 is the standard APEPDCL power complaint number and should be re-confirmed.',
    verified: false,
    checkedOn: '2026-12-30',
  },
  fire101: {
    url: 'https://fire.ap.gov.in/',
    note: 'Official AP Fire Services site unreachable from build environment on 2026-12-30; 101 is the standard fire helpline and should be re-confirmed.',
    verified: false,
    checkedOn: '2026-12-30',
  },
  medical108: {
    url: 'https://hmfw.ap.gov.in/',
    note: 'Official AP Health site certificate error on 2026-12-30; 108 is the standard ambulance helpline and should be re-confirmed.',
    verified: false,
    checkedOn: '2026-12-30',
  },
  police100: {
    url: 'https://appolice.gov.in/',
    note: 'Official AP Police site did not expose numbers in fetched content on 2026-12-30; 100 is the standard police helpline and should be re-confirmed.',
    verified: false,
    checkedOn: '2026-12-30',
  },
  emergency112: {
    url: 'https://erss.in/',
    note: 'ERSS page content did not list numbers in fetched content on 2026-12-30; 112 is the national emergency number and should be re-confirmed.',
    verified: false,
    checkedOn: '2026-12-30',
  },
  waterResources: {
    url: 'https://www.ap.gov.in/',
    note: 'No direct AP Water Resources helpline verified; general emergency 112 is shown for life danger.',
    verified: false,
    checkedOn: '2026-12-30',
  },
};

export const DEPARTMENTS = [
  {
    id: 'energy',
    name: 'APEPDCL (Energy)',
    handles: 'Live wires, fallen poles, transformers, power cuts',
    helpline: '1912',
    actions: ['Isolate power', 'Repair pole or lines', 'Restore power'],
    source: 'apepdcl',
  },
  {
    id: 'water_supply',
    name: 'GVMC Water Supply',
    handles: 'Burst pipes, valves, dirty water',
    helpline: GVMC_CALL_CENTRE,
    actions: ['Shut valve and repair burst pipe'],
    source: 'gvmc',
  },
  {
    id: 'drainage',
    name: 'GVMC Drainage',
    handles: 'Blocked drains, manholes, flooding',
    helpline: GVMC_CALL_CENTRE,
    actions: ['Enter, monitor and drain flooded area', 'Clear blocked drain'],
    source: 'gvmc',
  },
  {
    id: 'works',
    name: 'GVMC Works',
    handles: 'Roads, fallen trees, streetlights, barricading',
    helpline: GVMC_CALL_CENTRE,
    actions: ['Cordon the area', 'Remove fallen tree', 'Repair road damage'],
    source: 'gvmc',
  },
  {
    id: 'sanitation',
    name: 'GVMC Sanitation',
    handles: 'Garbage, dead animals',
    helpline: GVMC_CALL_CENTRE,
    actions: ['Clear garbage', 'Remove dead animal'],
    source: 'gvmc',
  },
  {
    id: 'water_resources',
    name: 'AP Water Resources',
    handles: 'Canals, reservoirs, bunds',
    helpline: GENERAL_EMERGENCY,
    actions: ['Inspect canal or bund breach'],
    source: 'waterResources',
  },
  {
    id: 'fire',
    name: 'Fire and Rescue',
    handles: 'Fire, people trapped',
    helpline: '101',
    actions: ['Fire and rescue response'],
    source: 'fire101',
  },
  {
    id: 'medical',
    name: 'Ambulance (Medical)',
    handles: 'Injuries',
    helpline: '108',
    actions: ['Medical assistance for injuries'],
    source: 'medical108',
  },
  {
    id: 'police',
    name: 'Police',
    handles: 'Traffic, crowd control',
    helpline: '100',
    actions: ['Traffic and crowd control'],
    source: 'police100',
  },
  {
    id: 'gas',
    name: 'LPG Emergency (Gas)',
    handles: 'LPG gas leaks',
    helpline: '1906',
    actions: ['LPG leak response'],
    source: 'lpg1906',
  },
  {
    id: 'needs_review',
    name: 'Needs review (operator)',
    handles: 'Reports that did not match any department rule',
    helpline: GVMC_CALL_CENTRE,
    actions: ['Needs review — route to the right department'],
    source: 'gvmc',
  },
];

export const DEPARTMENT_BY_ID = Object.fromEntries(
  DEPARTMENTS.map((d) => [d.id, d])
);

export function getDepartment(id) {
  return DEPARTMENT_BY_ID[id] || null;
}
