import { describe, it, expect } from 'vitest';
import { detectHazard, SAFETY_WARNING_TE } from '../src/services/safety.js';

describe('safety service', () => {
  it('exports the exact fixed Telugu safety warning', () => {
    expect(SAFETY_WARNING_TE).toBe(
      'ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి. షాక్ తగిలిన వారిని ముట్టుకోకండి. వెంటనే 112కి కాల్ చేయండి. ఎవరికైనా గాయం అయ్యిందా?'
    );
  });

  it('triggers on required English and Tenglish hazard phrases', () => {
    expect(detectHazard('wire spark avutundi')).toBe(true);
    expect(detectHazard('There are sparks near the pole')).toBe(true);
    expect(detectHazard('live wire fell down')).toBe(true);
    expect(detectHazard('current wire cut ayyindi')).toBe(true);
    expect(detectHazard('someone got shock')).toBe(true);
    expect(detectHazard('transformer fire')).toBe(true);
    expect(detectHazard('pole daggara nippu vastundi')).toBe(true);
    expect(detectHazard('wire padindi neellu lo')).toBe(true);
    expect(detectHazard('pole fell into water')).toBe(true);
  });

  it('triggers on required Telugu hazard phrases', () => {
    expect(detectHazard('వైర్ లో స్పార్క్ వస్తుంది')).toBe(true);
    expect(detectHazard('ఇక్కడ కరెంట్ తీగ తెగింది')).toBe(true);
    expect(detectHazard('పిల్లవాడికి షాక్ తగిలింది')).toBe(true);
    expect(detectHazard('ట్రాన్స్ఫార్మర్ లో మంట వచ్చింది')).toBe(true);
    expect(detectHazard('స్తంభం నీళ్లలో పడింది')).toBe(true);
    expect(detectHazard('తీగ నీటిలో ఉంది')).toBe(true);
  });

  it('does not trigger on safe outage or non-hazard reports', () => {
    expect(detectHazard('current ledu')).toBe(false);
    expect(detectHazard('Gajuwaka lo current ledu')).toBe(false);
    expect(detectHazard('water leak avutundi')).toBe(false);
    expect(detectHazard('drain block ayyindi')).toBe(false);
    expect(detectHazard('')).toBe(false);
    expect(detectHazard(null)).toBe(false);
  });
});
