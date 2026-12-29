// R4 T508 (FR-002 a FR-004, SC-005): POST /internal/availability. Horario, bloqueos, anticipación y 90 días en la zona
// del lugar, Galápagos incluida.
import { randomUUID } from 'node:crypto';
import { addMinutes, type Availability } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toInstant, toLocal } from '../src/schedules/local-time.js';
import { CATALOG_TOKEN, startReservationsApp } from './reservations-app.js';

let t: Awaited<ReturnType<typeof startReservationsApp>>;
beforeAll(async () => {
  t = await startReservationsApp();
});
afterAll(() => t.close());

const ALWAYS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, start: '00:00', durationMinutes: 1440 }));

/** Un día dentro de `days` días, en la zona. */
const day = (days: number, timeZone = 'America/Guayaquil') =>
  toLocal(new Date(Date.now() + days * 86_400_000), timeZone).slice(0, 10);

async function ask(
  resources: Array<{ resourceId: string; companyId: string; timeZone: string }>,
  from: string,
  to: string,
  token: string | null = CATALOG_TOKEN,
) {
  const req = t.internal().post('/internal/availability');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send({ resources, from, to });
}

async function room(ranges: object[] = ALWAYS, timeZone = 'America/Guayaquil', unitIds: string[] = []) {
  const business = t.business();
  const r = t.resource({ timeZone, unitIds });
  await r.admin.putSchedule(r.id, { ranges, version: 0 }).expect(200);
  const target = { resourceId: r.id, companyId: business.companyId, timeZone };
  const slots = async (from: string, to: string) => {
    const res = await ask([target], from, to);
    expect(res.status).toBe(200);
    return (res.body as Availability).resources[0]!;
  };
  return { business, r, target, slots };
}

describe('POST /internal/availability', () => {
  it('da solo las medias horas de atención, también de un tramo que pasa de la medianoche', async () => {
    // Sábado de 18:00 a 02:00.
    const s = await room([{ day: 6, start: '18:00', durationMinutes: 480 }]);
    let saturday = day(10);
    while (new Date(`${saturday}T12:00:00Z`).getUTCDay() !== 6) saturday = addMinutes(`${saturday}T00:00`, 1440).slice(0, 10);
    const sunday = addMinutes(`${saturday}T00:00`, 1440).slice(0, 10);
    const found = await s.slots(`${saturday}T00:00`, `${sunday}T23:30`);
    expect(found.slots).toHaveLength(16);
    expect(found.slots[0]).toEqual({ start: `${saturday}T18:00` });
    expect(found.slots.at(-1)).toEqual({ start: `${sunday}T01:30` });
  });

  it('un bloqueo del recurso entero marca sus medias horas; uno de unas unidades dice cuáles y cuándo', async () => {
    const date = day(10);
    const units = [randomUUID(), randomUUID()].sort();
    const s = await room(ALWAYS, 'America/Guayaquil', units);
    const block = (from: string, to: string, unitIds: string[]) =>
      s.r.admin.block(s.r.id, { id: randomUUID(), from: `${date}T${from}`, to: `${date}T${to}`, type: 'MAINTENANCE', unitIds }).expect(201);
    await block('10:00', '11:00', []);
    await block('12:00', '13:00', [units[0]!]);
    const found = await s.slots(`${date}T09:30`, `${date}T12:30`);
    expect(found.slots.map((x) => x.reason)).toEqual([undefined, 'BLOCKED', 'BLOCKED', undefined, undefined, undefined]);
    expect(found.busy).toEqual([{ from: `${date}T12:00`, to: `${date}T13:00`, unitIds: [units[0]] }]);
    // Fuera del periodo, nada.
    expect((await s.slots(`${date}T13:00`, `${date}T14:00`)).busy).toEqual([]);
  });

  // R4 T515: la búsqueda con fecha pregunta por 100 a la vez, cada uno en su zona.
  it('cien recursos de dos zonas a la vez: la misma hora del reloj es otro instante en Galápagos', async () => {
    const date = day(10);
    const mainland = await room();
    const islands = await room(ALWAYS, 'Pacific/Galapagos');
    // En Galápagos el reloj va una hora atrás: su bloqueo de las 14:00 es las 15:00 del continente.
    await islands.r.admin
      .block(islands.r.id, { id: randomUUID(), from: `${date}T14:00`, to: `${date}T15:00`, type: 'OTHER', unitIds: [] })
      .expect(201);
    const others = Array.from({ length: 98 }, () => ({
      resourceId: randomUUID(),
      companyId: randomUUID(),
      timeZone: 'America/Guayaquil',
    }));
    const res = await ask([mainland.target, islands.target, ...others], `${date}T14:00`, `${date}T16:00`);
    expect(res.status).toBe(200);
    const found = (res.body as Availability).resources;
    expect(found).toHaveLength(100);
    expect(found[0]!.slots.map((s) => s.reason)).toEqual([undefined, undefined, undefined, undefined]);
    expect(found[1]!.slots.map((s) => s.reason)).toEqual(['BLOCKED', 'BLOCKED', undefined, undefined]);
    expect(found[2]!.slots).toEqual([]);
  });

  it.each(['America/Guayaquil', 'Pacific/Galapagos'])(
    'la anticipación se cuenta en la zona del lugar: %s',
    async (timeZone) => {
      const s = await room(ALWAYS, timeZone);
      await s.business.admin.putSettings(s.business.companyId, { noticeHours: 5, gapMinutes: 0, version: 0 }).expect(200);
      const now = toLocal(new Date(), timeZone);
      const from = `${now.slice(0, 13)}:00`;
      const found = await s.slots(from, addMinutes(from, 8 * 60));
      for (const slot of found.slots) {
        const soon = toInstant(slot.start, timeZone).getTime() < Date.now() + 5 * 3600_000;
        expect(slot.reason, slot.start).toBe(soon ? 'TOO_SOON' : undefined);
      }
      expect(found.slots.filter((x) => x.reason === 'TOO_SOON').length).toBeGreaterThanOrEqual(10);
    },
  );

  it('sin ajustes guardados pide 24 horas, y nada más allá de 90 días', async () => {
    const s = await room();
    const soon = await s.slots(`${day(0)}T00:00`, `${day(0)}T01:00`);
    expect(soon.slots.map((x) => x.reason)).toEqual(['TOO_SOON', 'TOO_SOON']);
    expect((await s.slots(`${day(89)}T12:00`, `${day(89)}T13:00`)).slots[0]!.reason).toBeUndefined();
    expect((await s.slots(`${day(92)}T12:00`, `${day(92)}T13:00`)).slots[0]!.reason).toBe('TOO_FAR');
  });

  it('hasta 100 recursos a la vez; uno sin horario no tiene ninguna media hora', async () => {
    const s = await room();
    const empty = { resourceId: randomUUID(), companyId: randomUUID(), timeZone: 'America/Guayaquil' };
    const date = day(10);
    const res = await ask([s.target, empty], `${date}T10:00`, `${date}T11:00`);
    expect((res.body as Availability).resources.map((r) => r.slots.length)).toEqual([2, 0]);
    expect((await ask(Array.from({ length: 101 }, () => empty), `${date}T10:00`, `${date}T11:00`)).status).toBe(400);
    // De más de dos días, o al revés, no se hace la cuenta.
    expect((await ask([empty], `${date}T10:00`, `${day(13)}T10:00`)).status).toBe(400);
    expect((await ask([empty], `${date}T10:00`, `${date}T10:00`)).status).toBe(400);
    expect((await ask([{ ...empty, timeZone: 'Marte/Base' }], `${date}T10:00`, `${date}T11:00`)).status).toBe(400);
  });

  it('solo con el token del catálogo y por el puerto interno', async () => {
    const date = day(10);
    const target = { resourceId: randomUUID(), companyId: randomUUID(), timeZone: 'America/Guayaquil' };
    expect((await ask([target], `${date}T10:00`, `${date}T11:00`, null)).status).toBe(403);
    await t.anonymous().post('/internal/availability').set('Origin', 'https://localhost').set('Authorization', `Bearer ${CATALOG_TOKEN}`).send({}).expect(404);
  });
});
