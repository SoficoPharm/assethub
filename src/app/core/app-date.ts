import { Pipe, PipeTransform } from '@angular/core';

/**
 * The API returns every timestamp as ISO 8601 UTC ("...Z"). All dates are shown in
 * Egypt local time regardless of the browser's own time zone. Intl handles Egypt's DST,
 * which Angular's DatePipe (fixed offsets only) cannot.
 */
export const APP_TIME_ZONE = 'Africa/Cairo';

export type AppDateFormat = 'date' | 'datetime';

const formatters: Record<AppDateFormat, Intl.DateTimeFormat> = {
  date: new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit'
  }),
  datetime: new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
};

const yearFormatter = new Intl.DateTimeFormat('en-US', { timeZone: APP_TIME_ZONE, year: 'numeric' });

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/** Wall-clock date and time of an instant in Egypt time (month 1–12). */
export interface AppDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

/** "Oct 11, 2026" or "Oct 11, 2026, 15:49" in Egypt time; `fallback` for empty/invalid values. */
export function formatAppDate(
  value: string | Date | null | undefined,
  format: AppDateFormat = 'date',
  fallback = '—'
): string {
  const date = toDate(value);
  return date ? formatters[format].format(date) : fallback;
}

/** The instant's date and time in Egypt time, or null for empty/invalid values. */
export function appDateParts(value: string | Date | null | undefined): AppDateParts | null {
  const date = toDate(value);
  if (!date) return null;

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(partsFormatter.formatToParts(date).find(p => p.type === type)?.value ?? 0);

  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour') % 24, minute: part('minute') };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "26/10/2026 12:00" (dd/MM/yyyy HH:mm) in Egypt time; `fallback` for empty/invalid values. */
export function formatAppDateNumeric(value: string | Date | null | undefined, fallback = ''): string {
  const p = appDateParts(value);
  return p ? `${pad2(p.day)}/${pad2(p.month)}/${p.year} ${pad2(p.hour)}:${pad2(p.minute)}` : fallback;
}

/** "2026-10-26_1200" (yyyy-MM-dd_HHmm) in Egypt time, for file names. */
export function appFileTimestamp(value: string | Date = new Date()): string {
  const p = appDateParts(value) ?? appDateParts(new Date())!;
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}_${pad2(p.hour)}${pad2(p.minute)}`;
}

/** Calendar year of the instant in Egypt time. */
export function appYear(value: string | Date): number {
  const date = toDate(value) ?? new Date();
  return Number(yearFormatter.format(date));
}

@Pipe({ name: 'appDate', standalone: true })
export class AppDatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined, format: AppDateFormat = 'date', fallback = '—'): string {
    return formatAppDate(value, format, fallback);
  }
}
