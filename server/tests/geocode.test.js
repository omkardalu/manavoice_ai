import { describe, it, expect, vi } from 'vitest';
import {
  NOMINATIM_SEARCH_URL,
  VISAKHAPATNAM_BOUNDS,
  createGeocoder,
} from '../src/services/geocode.js';

function jsonResponse(data, ok = true, status = 200) {
  return { ok, status, json: async () => data };
}

describe('geocode service (Nominatim)', () => {
  it('searches Nominatim bounded to Visakhapatnam with a User-Agent and parses the result', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          lat: '17.74',
          lon: '83.31',
          display_name:
            'Kambalakonda, Visakhapatnam, Andhra Pradesh, India',
          name: 'Kambalakonda',
        },
      ])
    );
    const geocode = createGeocoder({
      fetchImpl,
      userAgent: 'ManaVoiceAI/1.0 (test)',
      now: () => 1000,
      sleep: async () => {},
    });

    const result = await geocode('Kambalakonda');

    expect(result).toMatchObject({
      lat: 17.74,
      lng: 83.31,
      name: 'Kambalakonda',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url.startsWith(NOMINATIM_SEARCH_URL)).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('q')).toBe('Kambalakonda');
    expect(params.get('format')).toBe('jsonv2');
    expect(params.get('limit')).toBe('1');
    expect(params.get('countrycodes')).toBe('in');
    expect(params.get('bounded')).toBe('1');
    expect(params.get('viewbox')).toBe(
      `${VISAKHAPATNAM_BOUNDS.minLng},${VISAKHAPATNAM_BOUNDS.maxLat},${VISAKHAPATNAM_BOUNDS.maxLng},${VISAKHAPATNAM_BOUNDS.minLat}`
    );
    expect(options.headers['User-Agent']).toBe('ManaVoiceAI/1.0 (test)');
  });

  it('enforces at most one request per second and caches repeated queries', async () => {
    let time = 10_000;
    const sleeps = [];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([]));
    const geocode = createGeocoder({
      fetchImpl,
      now: () => time,
      sleep: async (ms) => {
        sleeps.push(ms);
        time += ms;
      },
    });

    await geocode('Kambalakonda');
    expect(sleeps).toEqual([]);

    await geocode('Kambalakonda');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await geocode('Rushikonda');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1000]);
  });

  it('returns null for out-of-area results, HTTP errors and network failures', async () => {
    const outOfArea = createGeocoder({
      fetchImpl: vi
        .fn()
        .mockResolvedValue(
          jsonResponse([{ lat: '12.97', lon: '77.59', display_name: 'Bengaluru' }])
        ),
      now: () => 1,
      sleep: async () => {},
    });
    expect(await outOfArea('Bengaluru')).toBeNull();

    const httpError = createGeocoder({
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({}, false, 429)),
      now: () => 1,
      sleep: async () => {},
    });
    expect(await httpError('Anything')).toBeNull();

    const networkError = createGeocoder({
      fetchImpl: vi.fn().mockRejectedValue(new Error('offline')),
      now: () => 1,
      sleep: async () => {},
    });
    expect(await networkError('Anything')).toBeNull();
  });
});
