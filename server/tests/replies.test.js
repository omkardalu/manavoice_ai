import { describe, it, expect } from 'vitest';
import {
  ambiguousLandmarkReply,
  askNearbyLandmarkReply,
  confirmLandmarkReply,
  createdReply,
  deniedLandmarkReply,
  detectLanguage,
  fallbackBusyReply,
  geocodedConfirmReply,
  getTypeLabel,
  mergedReply,
  needsReviewCreatedReply,
  pickTtsLanguageCode,
  unknownLandmarkReply,
} from '../src/services/replies.js';

describe('language helpers and localized replies', () => {
  it('detects Telugu script versus Tenglish input', () => {
    expect(detectLanguage('గాజువాకలో కరెంట్ లేదు')).toBe('te');
    expect(detectLanguage('Gajuwaka lo current ledu')).toBe('tenglish');
    expect(detectLanguage('')).toBe('tenglish');
  });

  it('picks the TTS language from the reply script', () => {
    expect(pickTtsLanguageCode('ప్రమాదం! దూరంగా ఉండండి.')).toBe('te-IN');
    expect(pickTtsLanguageCode('Meeru cheppindi correct ena?')).toBe('en-IN');
  });

  it('returns Telugu-script replies when the caller writes Telugu', () => {
    const confirm = confirmLandmarkReply('te', {
      landmarkName: 'Gajuwaka Junction',
      type: 'power_outage',
    });
    expect(confirm).toContain('Gajuwaka Junction');
    expect(confirm).toMatch(/సరైనదేనా/);

    const created = createdReply('te', {
      landmarkName: 'Gajuwaka Junction',
      type: 'power_outage',
      etaMinutes: 90,
    });
    expect(created).toMatch(/నమోదు/);
    expect(created).toContain('90');

    expect(unknownLandmarkReply('te', 'Atlantis')).toMatch(/లేదు/);
    expect(ambiguousLandmarkReply('te', 'A, B')).toMatch(/ఎంపికలు/);
    expect(deniedLandmarkReply('te')).toMatch(/మళ్లీ/);
    expect(fallbackBusyReply('te')).toMatch(/కరెంట్/);
  });

  it('keeps Tenglish replies for Latin-script callers', () => {
    const confirm = confirmLandmarkReply('tenglish', {
      landmarkName: 'Gajuwaka Junction',
      type: 'power_outage',
    });
    expect(confirm).toContain('Gajuwaka Junction');
    expect(confirm).toMatch(/correct ena/);

    const merged = mergedReply('tenglish', {
      landmarkName: 'Gajuwaka Junction',
      type: 'power_outage',
      households: 3,
      etaMinutes: 45,
    });
    expect(merged).toMatch(/mock ETA/i);
    expect(merged).toContain('households: 3');
    expect(merged).toContain('45');

    expect(getTypeLabel('te', 'water_leak')).toMatch(/లీక్/);
    expect(getTypeLabel('tenglish', 'water_leak')).toBe('water leak');
  });

  it('localizes geocoded, nearby-landmark and needs-review replies', () => {
    expect(geocodedConfirmReply('tenglish', { placeName: 'Kambalakonda' })).toContain(
      'Kambalakonda'
    );
    expect(geocodedConfirmReply('te', { placeName: 'Kambalakonda' })).toMatch(/సరైనదేనా/);
    expect(askNearbyLandmarkReply('tenglish')).toMatch(/landmark/i);
    expect(askNearbyLandmarkReply('te')).toMatch(/ల్యాండ్/);
    expect(
      needsReviewCreatedReply('tenglish', {
        landmarkText: 'Mystery Colony',
        etaMinutes: 90,
      })
    ).toMatch(/needs review/i);
    expect(
      needsReviewCreatedReply('te', {
        landmarkText: 'Mystery Colony',
        etaMinutes: 90,
      })
    ).toMatch(/needs review/i);
  });
});
