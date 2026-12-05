export function isJoinWindowOpen(startsAt: string | Date, durationMinutes: number, now = new Date()): boolean {
  const start = new Date(startsAt).getTime();
  const current = now.getTime();
  return current >= start - 10 * 60_000 && current < start + durationMinutes * 60_000;
}

export function timeUntilSession(startsAt: string | Date, now = new Date()): string {
  const remaining = Math.max(0, new Date(startsAt).getTime() - now.getTime());
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days ? `${days}d ` : ''}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
