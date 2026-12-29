// R4: cuentas con la hora del reloj del lugar ("2027-03-01T09:30"). Aquí no hay zonas horarias: sumar es sumar en el
// reloj. Quien necesite el instante lo convierte con la zona del lugar.
// No importa nada que lleve a las ofertas: la función de precio usa este archivo.
import type { ScheduleRange } from './schedule.js';

export const SLOT_MINUTES = 30;
export const DAY_MINUTES = 1440;
export const WEEK_MINUTES = 7 * DAY_MINUTES;
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const wall = (local: string) => Date.parse(`${local}:00Z`);

export const addMinutes = (local: string, minutes: number) =>
  new Date(wall(local) + minutes * 60_000).toISOString().slice(0, 16);

export const minutesBetween = (from: string, to: string) => (wall(to) - wall(from)) / 60_000;

/** El comienzo de cada media hora de `from` a `to`, sin incluir `to`. */
export function halfHoursBetween(from: string, to: string): string[] {
  const count = Math.max(0, Math.floor(minutesBetween(from, to) / SLOT_MINUTES));
  return Array.from({ length: count }, (_, i) => addMinutes(from, i * SLOT_MINUTES));
}

/** Minuto de la semana: 0 es el lunes a las 00:00. */
export function weekMinute(local: string): number {
  const day = (new Date(wall(local)).getUTCDay() + 6) % 7;
  return day * DAY_MINUTES + minutesOf(local.slice(11));
}

/** Si esa media hora cae en algún tramo semanal, aunque el tramo venga del día o de la semana anterior. */
export function isOpen(ranges: readonly ScheduleRange[], local: string): boolean {
  const minute = weekMinute(local);
  return ranges.some((r) => {
    const start = (r.day - 1) * DAY_MINUTES + minutesOf(r.start);
    return (minute - start + WEEK_MINUTES) % WEEK_MINUTES < r.durationMinutes;
  });
}
