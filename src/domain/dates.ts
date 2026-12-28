// Hermes can keep the old offset in Date getters after Android switches zones.
// A fresh formatter reads the device's current zone every time we check the clock.
export function localDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

// Both ends of the date-only picker use UTC to preserve the exact calendar label.
export function pickerDate(day: string): Date {
  return new Date(day + 'T12:00:00Z');
}

export function pickerDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function validDay(day: string): boolean {
  return (
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day + 'T00:00:00Z')) &&
    new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day
  );
}

const dayMs = 86_400_000;
const utcMidnight = (day: string) => Date.parse(day + 'T00:00:00Z');

export function shiftDay(today: string, days: number): string {
  return new Date(utcMidnight(today) + days * dayMs).toISOString().slice(0, 10);
}

export function daysUntil(day: string, today: string): number {
  return (utcMidnight(day) - utcMidnight(today)) / dayMs;
}

export type Group = 'past' | 'soon' | 'later' | 'unknown';

export function group(day: string | null, today: string): Group {
  if (!day) return 'unknown';
  const days = daysUntil(day, today);
  return days < 0 ? 'past' : days <= 3 ? 'soon' : 'later';
}

export function prettyDay(day: string, today?: string): string {
  return pickerDate(day).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: day.slice(0, 4) === today?.slice(0, 4) ? undefined : 'numeric',
  });
}

export function dateLabel(day: string | null, today: string): string {
  if (!day) return 'No date';
  const days = daysUntil(day, today);
  if (days < 0) return 'Past date · ' + prettyDay(day, today);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days <= 3) return `In ${days} days`;
  return prettyDay(day, today);
}
