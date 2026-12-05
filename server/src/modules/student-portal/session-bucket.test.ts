import { describe, expect, it } from 'vitest';
import { getSessionBucket } from './session-bucket.js';

describe('getSessionBucket', () => {
  const start = new Date('2026-03-01T10:00:00.000Z');

  it('uses inclusive start and end-exclusive boundaries', () => {
    expect(getSessionBucket(start, 30, new Date(start.getTime() - 1))).toBe('UPCOMING');
    expect(getSessionBucket(start, 30, start)).toBe('LIVE');
    expect(getSessionBucket(start, 30, new Date(start.getTime() + 30 * 60_000 - 1))).toBe('LIVE');
    expect(getSessionBucket(start, 30, new Date(start.getTime() + 30 * 60_000))).toBe('PAST');
  });
});
