// R4: fechas del calendario y cómo se leen. Sin zona: la hora es la del lugar.
import { addMinutes, DAY_MINUTES } from '@spaceglobal/contracts';

export const addDays = (date: string, days: number) => addMinutes(`${date}T00:00`, days * DAY_MINUTES).slice(0, 10);

/** El día que marca hoy el reloj de esa zona. */
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-EC', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

export const longDate = (date: string) => dateText(date, { weekday: 'long', day: 'numeric', month: 'long' });
