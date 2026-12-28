// R3 T435: los bloqueos se escriben en hora del lugar y se guardan como instantes.
const formats = new Map<string, Intl.DateTimeFormat>();

/** La hora del reloj en esa zona, como "2027-03-06T18:00". */
export function toLocal(instant: Date, timeZone: string): string {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formats.set(timeZone, format);
  }
  const parts = new Map(format.formatToParts(instant).map((p) => [p.type, p.value]));
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}T${parts.get('hour')}:${parts.get('minute')}`;
}

/** El instante en que el reloj de esa zona marca `local`. */
export function toInstant(local: string, timeZone: string): Date {
  const wall = Date.parse(`${local}:00Z`);
  const offset = (at: number) => Date.parse(`${toLocal(new Date(at), timeZone)}:00Z`) - at;
  // Dos pasos: el desfase puede ser otro al otro lado de un cambio de horario.
  return new Date(wall - offset(wall - offset(wall)));
}
