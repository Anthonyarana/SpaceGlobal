// R4 T515 (FR-001, FR-002, FR-014): la búsqueda con fecha y horas. El total se calcula en SQL y se compara con la función
// de precio; solo sale lo que la ficha cotiza como disponible. Reservas es falso aquí: lo que ella calcula (zonas,
// anticipación, bloqueos) se prueba en svc-reservations.
import { randomUUID } from 'node:crypto';
import { placeIds, type Discount, priceOf, type PublicList, type Quote } from '@spaceglobal/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startCatalogApp } from './catalog-app.js';
import { type App, seller, sql } from './offers-app.js';

let t: App;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  await sql('DELETE FROM catalogo.oferta_recurso');
  t.reservations.asked.length = 0;
});

// 2027-03-01 es lunes. El horario de prueba es de 08:00 a 18:00, todos los días.
const DATE = '2027-03-01';
const at = (time: string, date = DATE) => `${date}T${time}`;
const PERIOD = { from: at('13:00'), to: at('15:00') };
const ALWAYS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, start: '00:00', durationMinutes: 1440 }));
const money = (amount: string) => ({ price: { amount, currency: 'USD' } });

const request = (query: Record<string, string>) =>
  t.anonymous().get(`/public/offers?${new URLSearchParams(query).toString()}`);
const search = async (query: Record<string, string> = PERIOD) => (await request(query).expect(200)).body as PublicList;
const found = async (query: Record<string, string> = PERIOD) => (await search(query)).items.map((i) => i.id);
const totals = async (query: Record<string, string> = PERIOD) =>
  (await search(query)).items.map((i) => [i.id, i.total?.amount]);
const quote = async (offerId: string, query: Record<string, string>) =>
  (await t.anonymous().get(`/public/offers/${offerId}/quote?${new URLSearchParams(query).toString()}`).expect(200))
    .body as Quote;

async function everything(query: Record<string, string>) {
  const items: PublicList['items'] = [];
  let cursor: string | null = null;
  let parts = 0;
  do {
    const page: PublicList = await search({ ...query, ...(cursor ? { cursor } : {}) });
    items.push(...page.items);
    cursor = page.next;
    parts += 1;
  } while (cursor && parts < 20);
  return { items, parts };
}

/** Publicaciones puestas directo en la base: registrarlas una por una tardaría demasiado. */
async function insert(
  business: Awaited<ReturnType<typeof seller>>,
  { price = '10.00', minimumHours = 1, discount = null as Discount | null, quantity = 5, hours = ALWAYS } = {},
) {
  const resourceId = randomUUID();
  const offerId = randomUUID();
  await sql(
    `INSERT INTO catalogo.recurso (id, empresa_id, establecimiento_id, clase, categoria_codigo, nombre, descripcion,
       cantidad, pais, zona_horaria, actualizado_en)
     VALUES ($1, $2, $3, 'LOGISTICS', 'TRANSPORT', 'Transporte', 'De prueba', $4, 'EC', 'America/Guayaquil', now())`,
    [resourceId, business.companyId, business.home.establishmentId, quantity],
  );
  const start = discount ? Number(discount.start.slice(0, 2)) * 60 + Number(discount.start.slice(3)) : null;
  await sql(
    `INSERT INTO catalogo.oferta_recurso (id, recurso_id, titulo, precio, moneda, minimo_horas, cancelacion, estado,
       publicada_en, actualizado_en, descuento_porcentaje, descuento_dias, descuento_inicio, descuento_duracion)
     VALUES ($1, $2, 'Oferta', $3, 'USD', $4, 'FLEXIBLE', 'PUBLISHED', now(), now(), $5, $6, $7, $8)`,
    [offerId, resourceId, price, minimumHours, discount?.percent ?? null, discount?.days ?? [], start,
      discount?.durationMinutes ?? null],
  );
  t.reservations.schedules.set(resourceId, hours);
  return { resourceId, offerId };
}

describe('fecha, inicio y fin', () => {
  it('van juntos, en medias horas, con el fin después y a lo más 24 horas: si no, 400', async () => {
    const bad: Array<Record<string, string>> = [
      { from: at('13:00') },
      { to: at('15:00') },
      { from: at('13:00'), to: at('13:00') },
      { from: at('15:00'), to: at('13:00') },
      { from: at('13:15'), to: at('15:00') },
      { from: at('13:00'), to: at('13:30', '2027-03-02') },
      { from: '2027-02-30T13:00', to: at('15:00') },
      { from: DATE, to: DATE },
    ];
    for (const query of bad) await request(query).expect(400);
    await request({ from: at('13:00'), to: at('13:00', '2027-03-02') }).expect(200);
  });

  it('sin fecha no hay total ni se pregunta a reservas', async () => {
    const business = await seller(t);
    await insert(business);
    const page = await search({});
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty('total');
    expect(t.reservations.asked).toEqual([]);
  });

  it('sin reservas, 503 con fecha; sin fecha sigue funcionando', async () => {
    await insert(await seller(t));
    t.reservations.down = true;
    try {
      await request(PERIOD).expect(503);
      expect((await search({})).items).toHaveLength(1);
    } finally {
      t.reservations.down = false;
    }
  });

  it('el «Ver más» de una búsqueda sin fecha no sirve con fecha', async () => {
    const business = await seller(t);
    for (let i = 0; i < 21; i += 1) await insert(business);
    const plain = (await search({})).next!;
    await request({ ...PERIOD, cursor: plain }).expect(400);
    const dated = (await search()).next!;
    await request({ cursor: dated }).expect(400);
  });
});

describe('solo lo que se puede reservar', () => {
  it('horario, bloqueos, anticipación, 90 días, mínimo y aforo', async () => {
    const business = await seller(t);
    const free = await business.published({}, money('10.00'));
    const blocked = await business.published({}, money('10.00'));
    const soon = await business.published({}, money('10.00'));
    const far = await business.published({}, money('10.00'));
    const closed = await business.published({}, money('10.00'));
    const long = await business.published({}, { ...money('10.00'), minimumHours: 3 });
    // La anticipación es del comienzo: que la segunda media hora diga algo no la quita.
    t.reservations.reasons.set(`${blocked.id}:${at('14:30')}`, 'BLOCKED');
    t.reservations.reasons.set(`${soon.id}:${at('13:00')}`, 'TOO_SOON');
    t.reservations.reasons.set(`${far.id}:${at('13:00')}`, 'TOO_FAR');
    t.reservations.schedules.set(closed.id, [{ day: 1, start: '08:00', durationMinutes: 360 }]);

    expect(await found()).toEqual([free.offerId]);
    expect((await found({ from: at('09:00'), to: at('12:00') })).sort()).toEqual(
      [free, blocked, soon, far, closed, long].map((r) => r.offerId).sort(),
    );
    expect(await found({ ...PERIOD, quantity: '12' })).toEqual([free.offerId]);
    expect(await found({ ...PERIOD, quantity: '13' })).toEqual([]);
  });

  it('las unidades tienen que estar libres de principio a fin, y una bloqueada y trasladada no se cuenta dos veces', async () => {
    const business = await seller(t);
    const chairs = await business.published({ kind: 'FURNITURE', quantity: 3, name: 'Sillas' }, money('2.00'));
    const units = (await sql<{ id: string }>('SELECT id FROM catalogo.unidad_inventario WHERE recurso_id = $1', [chairs.id])).map(
      (u) => u.id,
    );
    t.reservations.busy.set(chairs.id, [
      { from: at('13:00'), to: at('14:00'), unitIds: [units[0]!] },
      { from: at('14:00'), to: at('15:00'), unitIds: [units[1]!] },
    ]);
    // Cada hora quedan 2, pero de principio a fin solo 1.
    expect(await found({ ...PERIOD, quantity: '1' })).toEqual([chairs.offerId]);
    expect(await found({ ...PERIOD, quantity: '2' })).toEqual([]);
    // La primera se trasladó: se ofrecen 2 y el bloqueo de esa ya no resta.
    await sql('UPDATE catalogo.unidad_inventario SET establecimiento_id = $2 WHERE id = $1', [units[0], randomUUID()]);
    expect(await found({ ...PERIOD, quantity: '1' })).toEqual([chairs.offerId]);
    t.reservations.busy.set(chairs.id, [{ ...PERIOD, unitIds: [units[0]!] }]);
    expect(await found({ ...PERIOD, quantity: '2' })).toEqual([chairs.offerId]);
    expect(await found({ ...PERIOD, quantity: '3' })).toEqual([]);
  });

  it('un espacio o un servicio con todos sus lugares apartados no sale', async () => {
    const business = await seller(t);
    const room = await business.published({}, money('10.00'));
    t.reservations.busy.set(room.id, [{ ...PERIOD, unitIds: placeIds(room.id, 1) }]);
    expect(await found(PERIOD)).not.toContain(room.offerId);
    const quoted = await t.anonymous().get(`/public/offers/${room.offerId}/quote?${new URLSearchParams(PERIOD).toString()}`);
    expect(quoted.body).toMatchObject({ available: false, reason: 'TAKEN' });
    t.reservations.busy.delete(room.id);
    expect(await found(PERIOD)).toContain(room.offerId);
  });

  it('junto con los otros filtros, y sin lo suspendido', async () => {
    const business = await seller(t);
    const room = await business.published({}, money('10.00'));
    const chairs = await business.published({ kind: 'FURNITURE', quantity: 10, name: 'Sillas' }, money('2.00'));
    expect(await found({ ...PERIOD, type: 'rooms' })).toEqual([room.offerId]);
    expect(await found({ ...PERIOD, maxPrice: '5' })).toEqual([chairs.offerId]);
    expect(await found({ ...PERIOD, country: 'EC', division: '01', city: '0101' })).toEqual([]);
    t.organizations.verify(business.companyId, false);
    expect(await found()).toEqual([]);
  });

  it('todo lo que sale se cotiza en la ficha con el mismo total y como disponible, y lo demás no', async () => {
    const business = await seller(t);
    const discount = { percent: 30, days: [1], start: '14:00', durationMinutes: 120 };
    const all = [
      await business.published({}, { ...money('10.00'), discount }),
      await business.published({ kind: 'FURNITURE', quantity: 4, name: 'Sillas' }, { ...money('1.25'), discount }),
      await business.published({ kind: 'LOGISTICS', quantity: 2, name: 'Transporte' }, money('7.33')),
      await business.published({}, { ...money('10.00'), minimumHours: 3 }),
    ];
    for (const query of [PERIOD, { ...PERIOD, quantity: '2' }, { ...PERIOD, quantity: '5' }]) {
      const items = (await search(query)).items;
      for (const { offerId } of all) {
        const listed = items.find((i) => i.id === offerId);
        const quoted = await quote(offerId, query);
        expect(quoted.available).toBe(!!listed);
        if (listed) expect(listed.total).toEqual({ amount: quoted.total, currency: 'USD' });
      }
    }
  });
});

describe('total y orden', () => {
  it('el total de SQL es igual al de priceOf: descuentos, medianoche, fin de semana y cantidad', async () => {
    const business = await seller(t);
    const offers = new Map<string, { price: string; discount: Discount | null }>();
    // Fijo, para que un fallo se pueda repetir.
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const time = (slot: number) => `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`;
    for (let i = 0; i < 40; i += 1) {
      const price = i === 0 ? '0.01' : i === 1 ? '99999999.99' : `${1 + random(60)}.${String(random(100)).padStart(2, '0')}`;
      const discount: Discount | null =
        i % 5 === 0
          ? null
          : {
              percent: 5 + random(46),
              days: [1, 2, 3, 4, 5, 6, 7].filter(() => random(2) === 0).concat([1 + random(7)]),
              start: time(random(48)),
              durationMinutes: 30 * (1 + random(48)),
            };
      if (discount) discount.days = [...new Set(discount.days)].sort();
      const made = await insert(business, { price, discount, quantity: 1000 });
      offers.set(made.offerId, { price, discount });
    }
    const periods = [
      { from: at('13:00'), to: at('15:00') },
      { from: at('08:00'), to: at('09:30') },
      { from: at('23:00'), to: at('01:30', '2027-03-02') },
      { from: at('00:00'), to: at('00:00', '2027-03-02') },
      // De domingo a lunes: la franja puede venir de la semana anterior.
      { from: at('22:00', '2027-03-07'), to: at('03:00', '2027-03-08') },
      { from: at('00:30', '2027-03-08'), to: at('12:00', '2027-03-08') },
      { from: at('17:30', '2027-03-06'), to: at('17:00', '2027-03-07') },
    ];
    let compared = 0;
    for (const period of periods) {
      for (const quantity of [1, 7, 1000]) {
        const { items } = await everything({ ...period, quantity: String(quantity) });
        expect(items).toHaveLength(offers.size);
        for (const item of items) {
          const { price, discount } = offers.get(item.id)!;
          expect(item.total?.amount, `${price} ${JSON.stringify(discount)} ${period.from} ${period.to} x${quantity}`).toBe(
            priceOf({ price, discount, units: quantity, ...period }).total,
          );
          compared += 1;
        }
        const order = items.map((i) => [Math.round(Number(i.total!.amount) * 100), i.id] as const);
        expect(order).toEqual([...order].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])));
      }
    }
    expect(compared).toBe(periods.length * 3 * offers.size);
  });

  it('en un espacio la cantidad son personas y no cambia el total', async () => {
    const business = await seller(t);
    const room = await business.published({}, money('10.00'));
    expect(await totals({ ...PERIOD, quantity: '8' })).toEqual([[room.offerId, '20.00']]);
  });

  it('del total más bajo al más alto, no del precio por hora; a igual total, por id', async () => {
    const business = await seller(t);
    const cheaper = await insert(business, {
      price: '12.00',
      discount: { percent: 50, days: [1], start: '13:00', durationMinutes: 120 },
    });
    const plain = [await insert(business, { price: '8.00' }), await insert(business, { price: '8.00' })];
    expect(await totals()).toEqual([
      [cheaper.offerId, '12.00'],
      ...plain.map((p) => p.offerId).sort().map((id) => [id, '16.00']),
    ]);
  });
});

describe('por tandas', () => {
  it('«Ver más» no salta ni repite con totales iguales', async () => {
    const business = await seller(t);
    const made: string[] = [];
    for (let i = 0; i < 47; i += 1) made.push((await insert(business, { price: i % 2 ? '5.00' : '6.00' })).offerId);
    const { items, parts } = await everything(PERIOD);
    expect(parts).toBe(3);
    expect(items.map((i) => i.id).sort()).toEqual(made.sort());
  });

  it('de 100 en 100, hasta 200 revisadas, con una sola llamada a reservas por tanda', async () => {
    const business = await seller(t);
    const free: string[] = [];
    // 230 ocupadas y baratas delante de 5 libres.
    for (let i = 0; i < 230; i += 1) {
      const made = await insert(business, { price: '1.00' });
      t.reservations.reasons.set(`${made.resourceId}:${at('13:00')}`, 'BLOCKED');
    }
    for (let i = 0; i < 5; i += 1) free.push((await insert(business, { price: '2.00' })).offerId);

    const first = await search();
    expect(first.items).toEqual([]);
    expect(first.next).not.toBeNull();
    expect(t.reservations.asked.map((q) => q.resources.length)).toEqual([100, 100]);
    expect(t.reservations.asked[0]).toMatchObject(PERIOD);

    t.reservations.asked.length = 0;
    const second = await search({ ...PERIOD, cursor: first.next! });
    expect(second.items.map((i) => i.id).sort()).toEqual(free.sort());
    expect(second.next).toBeNull();
    expect(t.reservations.asked.map((q) => q.resources.length)).toEqual([35]);
  }, 120_000);

  it('cada recurso viaja con la zona de su lugar, Galápagos incluida', async () => {
    const mainland = await seller(t);
    const islands = await seller(t, { division: '20', city: '2001', timeZone: 'Pacific/Galapagos' }, 'Islas');
    const a = await mainland.published({}, money('10.00'));
    const b = await islands.published({}, money('11.00'));
    expect(await found()).toEqual([a.offerId, b.offerId]);
    expect(t.reservations.asked).toHaveLength(1);
    expect(new Map(t.reservations.asked[0]!.resources.map((r) => [r.resourceId, r.timeZone]))).toEqual(
      new Map([
        [a.id, 'America/Guayaquil'],
        [b.id, 'Pacific/Galapagos'],
      ]),
    );
  });
});
