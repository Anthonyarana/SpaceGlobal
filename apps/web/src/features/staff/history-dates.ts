/** El instante en que empieza un día (AAAA-MM-DD) en una zona horaria. `daysLater` 1 es el día siguiente. */
export function startOfDay(date: string, timeZone: string, daysLater = 0): string {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const offset = (at: number) => {
    const part = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, Number(p.value)]));
    return Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute, part.second) - at;
  };
  const wall = Date.parse(`${date}T00:00:00Z`) + daysLater * 86_400_000;
  return new Date(wall - offset(wall - offset(wall))).toISOString();
}
