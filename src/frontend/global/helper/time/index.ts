export const WaitForMilliSecond = (delay: number) => {
  return new Promise((res) => setTimeout(res, delay));
};

// The API emits timestamps without a timezone suffix; they are UTC.
export const ParseApiTimestamp = (iso: string): Date | null => {
  if (!iso) return null;
  const d = new Date(iso.includes('Z') || iso.includes('+') ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

// Keeps only points whose timestamp falls inside [from, to]; open bounds are not applied.
export const FilterToRange = <T extends { timestamp: string }>(
  points: T[],
  from?: string,
  to?: string,
): T[] => {
  const fromMs = from ? ParseApiTimestamp(from)?.getTime() ?? -Infinity : -Infinity;
  const toMs = to ? ParseApiTimestamp(to)?.getTime() ?? Infinity : Infinity;
  return points.filter((p) => {
    const t = ParseApiTimestamp(p.timestamp)?.getTime();
    return t !== undefined && t >= fromMs && t <= toMs;
  });
};

export const RelativeTimeFromNow =(iso: string, now: number = Date.now()): string => {
  const d = ParseApiTimestamp(iso);
  if (!d) return '—';

  const seconds = Math.round((now - d.getTime()) / 1000);
  if (seconds < 0) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};
