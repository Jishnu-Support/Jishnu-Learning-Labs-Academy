import { describe, expect, it } from 'vitest';
import { isJoinWindowOpen } from './expert-sessions';

describe('isJoinWindowOpen', () => {
  const start = new Date('2026-03-01T10:00:00.000Z');

  it('opens ten minutes before the start and closes at the end', () => {
    expect(isJoinWindowOpen(start, 30, new Date(start.getTime() - 10 * 60_000))).toBe(true);
    expect(isJoinWindowOpen(start, 30, new Date(start.getTime() + 30 * 60_000 - 1))).toBe(true);
    expect(isJoinWindowOpen(start, 30, new Date(start.getTime() + 30 * 60_000))).toBe(false);
    expect(isJoinWindowOpen(start, 30, new Date(start.getTime() - 10 * 60_000 - 1))).toBe(false);
  });
});
