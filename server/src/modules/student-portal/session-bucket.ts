export type SessionBucket = 'LIVE' | 'UPCOMING' | 'PAST';

export function getSessionBucket(startsAt: Date, durationMinutes: number, now: Date): SessionBucket {
  const start = startsAt.getTime();
  const current = now.getTime();
  if (start > current) return 'UPCOMING';
  return current < start + durationMinutes * 60_000 ? 'LIVE' : 'PAST';
}
