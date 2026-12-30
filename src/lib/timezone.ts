export const TAIPEI_TZ = 'Asia/Taipei';
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * Returns YYYY-MM-DD in Asia/Taipei (UTC+8) for a given Date.
 */
export function getTaipeiDate(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + TAIPEI_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns HH:MM in Asia/Taipei (UTC+8) for a given Date.
 */
export function getTaipeiTimeHHMM(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + TAIPEI_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function toTaipeiDateFromIso(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`無效的日期時間格式：${isoString}`);
  }
  return getTaipeiDate(d);
}

/**
 * Checks whether an activity crosses Asia/Taipei midnight (starts on day D, ends on day D+1).
 */
export function detectCrossTaipeiMidnight(startedAtIso: string | null, endedAtIso: string | null, durationMinutes?: number | null): boolean {
  if (!startedAtIso) return false;
  const start = new Date(startedAtIso);
  if (Number.isNaN(start.getTime())) return false;
  let end: Date | null = null;
  if (endedAtIso) {
    end = new Date(endedAtIso);
  } else if (durationMinutes && durationMinutes > 0) {
    end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  }
  if (!end || Number.isNaN(end.getTime())) return false;
  return getTaipeiDate(start) !== getTaipeiDate(end);
}

export function isValidYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseYmdToUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(ymd: string, days: number): string {
  const ms = parseYmdToUtcMs(ymd) + days * 24 * 60 * 60 * 1000;
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDays(fromYmd: string, toYmd: string): number {
  return Math.round((parseYmdToUtcMs(toYmd) - parseYmdToUtcMs(fromYmd)) / (24 * 60 * 60 * 1000));
}

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

export function getWeekdayZh(ymd: string): string {
  const dt = new Date(parseYmdToUtcMs(ymd));
  return WEEKDAYS_ZH[dt.getUTCDay()] ?? '';
}

export function formatDisplayDateZh(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${y}/${m}/${d}（${getWeekdayZh(ymd)}）`;
}

export function formatShortDate(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${Number(m)}/${Number(d)}`;
}

export function findClosestDateInRange(
  targetDate: string,
  startDate: string,
  endDate: string
): { resolvedDate: string; outOfRange: boolean; direction: 'before' | 'after' | 'in_range' } {
  if (targetDate < startDate) {
    return { resolvedDate: startDate, outOfRange: true, direction: 'before' };
  }
  if (targetDate > endDate) {
    return { resolvedDate: endDate, outOfRange: true, direction: 'after' };
  }
  return { resolvedDate: targetDate, outOfRange: false, direction: 'in_range' };
}

export function formatMinutesZh(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins} 分`;
  if (mins === 0) return `${hrs} 小時`;
  return `${hrs} 小時 ${mins} 分`;
}

export function formatRunPace(minutes: number | null, distanceMeters: number | null): string | null {
  if (!minutes || !distanceMeters || distanceMeters <= 0) return null;
  const km = distanceMeters / 1000;
  const secPerKm = Math.round((minutes * 60) / km);
  const mm = Math.floor(secPerKm / 60);
  const ss = String(secPerKm % 60).padStart(2, '0');
  return `${mm}:${ss}/km`;
}

export function formatSwimPace(minutes: number | null, distanceMeters: number | null): string | null {
  if (!minutes || !distanceMeters || distanceMeters <= 0) return null;
  const secPer100m = Math.round((minutes * 60 * 100) / distanceMeters);
  const mm = Math.floor(secPer100m / 60);
  const ss = String(secPer100m % 60).padStart(2, '0');
  return `${mm}:${ss}/100m`;
}

export function formatBikeSpeed(minutes: number | null, distanceMeters: number | null): string | null {
  if (!minutes || !distanceMeters || distanceMeters <= 0) return null;
  const km = distanceMeters / 1000;
  const hours = minutes / 60;
  return `${(km / hours).toFixed(1)} km/h`;
}

export function timeHHMMToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
