import { config } from '../config.js';

export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';

// Bounding box around Visakhapatnam city/district:
// left longitude, top latitude, right longitude, bottom latitude.
export const VISAKHAPATNAM_BOUNDS = {
  minLng: 83.05,
  minLat: 17.5,
  maxLng: 83.45,
  maxLat: 17.95,
};

export function createGeocoder({
  fetchImpl = fetch,
  userAgent = config.nominatimUserAgent,
  minIntervalMs = 1000,
  cacheTtlMs = 24 * 60 * 60 * 1000,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const cache = new Map();
  let lastRequestAt = -Infinity;
  let queue = Promise.resolve();

  function schedule(task) {
    const run = queue.then(async () => {
      const wait = lastRequestAt + minIntervalMs - now();
      if (wait > 0) {
        await sleep(wait);
      }
      lastRequestAt = now();
      return task();
    });
    queue = run.catch(() => {});
    return run;
  }

  async function geocodePlace(rawQuery) {
    const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
    if (query.length < 2) {
      return null;
    }

    const key = query.toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now()) {
      return cached.value;
    }

    const result = await schedule(async () => {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '1',
        countrycodes: 'in',
        bounded: '1',
        viewbox: `${VISAKHAPATNAM_BOUNDS.minLng},${VISAKHAPATNAM_BOUNDS.maxLat},${VISAKHAPATNAM_BOUNDS.maxLng},${VISAKHAPATNAM_BOUNDS.minLat}`,
        'accept-language': 'en,te',
      });

      let res;
      try {
        res = await fetchImpl(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
          headers: {
            'User-Agent': userAgent,
            Accept: 'application/json',
          },
        });
      } catch {
        return null;
      }

      if (!res.ok) {
        return null;
      }

      let data;
      try {
        data = await res.json();
      } catch {
        return null;
      }

      if (!Array.isArray(data) || data.length === 0) {
        return null;
      }

      const item = data[0];
      const lat = Number(item?.lat);
      const lng = Number(item?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
      }
      if (
        lat < VISAKHAPATNAM_BOUNDS.minLat ||
        lat > VISAKHAPATNAM_BOUNDS.maxLat ||
        lng < VISAKHAPATNAM_BOUNDS.minLng ||
        lng > VISAKHAPATNAM_BOUNDS.maxLng
      ) {
        return null;
      }

      const displayName =
        typeof item.display_name === 'string' ? item.display_name : '';
      const name =
        (typeof item.name === 'string' && item.name.trim()) ||
        displayName.split(',')[0].trim() ||
        query;

      return { lat, lng, name, displayName };
    });

    cache.set(key, { value: result, expiresAt: now() + cacheTtlMs });
    return result;
  }

  geocodePlace.clearCache = () => cache.clear();
  return geocodePlace;
}

export const geocodePlace = createGeocoder();
