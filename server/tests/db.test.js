import { describe, it, expect } from 'vitest';
import { connectDb, getDbStatus, mapReadyState } from '../src/db.js';

describe('db helpers', () => {
  it('maps mongoose readyState values to readable statuses', () => {
    expect(mapReadyState(0)).toBe('disconnected');
    expect(mapReadyState(1)).toBe('connected');
    expect(mapReadyState(2)).toBe('connecting');
    expect(mapReadyState(3)).toBe('disconnecting');
    expect(mapReadyState(99)).toBe('disconnected');
  });

  it('reports disconnected before connecting', () => {
    expect(getDbStatus()).toBe('disconnected');
  });

  it('throws when connectDb is called without a URI', async () => {
    await expect(connectDb('')).rejects.toThrow(/MONGODB_URI/i);
  });
});
