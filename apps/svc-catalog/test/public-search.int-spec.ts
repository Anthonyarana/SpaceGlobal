// R4 T501 (FR-001): los filtros del buscador sin fecha. Ciudad, categoría, personas o unidades y precio por hora, solos y
// juntos. La ciudad la sabe organizaciones: el catálogo no guarda copia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startCatalogApp } from './catalog-app.js';
import { seller, sql } from './offers-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
beforeEach(() => sql('DELETE FROM catalogo.oferta_recurso'));

const QUEVEDO = { country: 'EC', division: '12', city: '1205' };
const GUAYAQUIL = { country: 'EC', division: '09', city: '0901' };

const search = async (query: Record<string, string>) =>
  (await t.anonymous().get(`/public/offers?${new URLSearchParams(query).toString()}`).expect(200)).body as {
    items: Array<{ id: string }>;
    next: string | null;
  };
const ids = async (query: Record<string, string>) => (await search(query)).items.map((i) => i.id).sort();
const sorted = (...list: string[]) => [...list].sort();

/** Una sala en Quevedo ($10, 30 personas), otra en Guayaquil ($20, 12) y 10 sillas en Quevedo ($2). */
async function market() {
  const quevedo = await seller(t, QUEVEDO);
  const guayaquil = await seller(t, GUAYAQUIL, 'Salas del Puerto');
  const price = (amount: string) => ({ price: { amount, currency: 'USD' } });
  const big = await quevedo.published({}, price('10.00'));
  await sql('UPDATE catalogo.espacio_detalle SET aforo = 30 WHERE recurso_id = $1', [big.id]);
  const small = await guayaquil.published({}, price('20.00'));
  const chairs = await quevedo.published({ kind: 'FURNITURE', quantity: 10, name: 'Sillas' }, price('2.00'));
  return { quevedo, guayaquil, big, small, chairs };
}

describe('filtros del catálogo sin cuenta', () => {
  it('por ciudad, y la ciudad se pregunta a organizaciones', async () => {
    const m = await market();
    t.organizations.placesAsked.length = 0;
    expect(await ids(QUEVEDO)).toEqual(sorted(m.big.offerId, m.chairs.offerId));
    expect(await ids(GUAYAQUIL)).toEqual([m.small.offerId]);
    expect(t.organizations.placesAsked).toEqual([QUEVEDO, GUAYAQUIL]);
    expect(await search({ country: 'EC', division: '01', city: '0101' })).toEqual({ items: [], next: null });
  });

  it('por personas o unidades: aforo en un espacio, unidades en el local en lo demás', async () => {
    const m = await market();
    expect(await ids({ quantity: '10' })).toEqual(sorted(m.big.offerId, m.small.offerId, m.chairs.offerId));
    expect(await ids({ quantity: '11' })).toEqual(sorted(m.big.offerId, m.small.offerId));
    expect(await ids({ quantity: '13' })).toEqual([m.big.offerId]);
    // Dos sillas se fueron a otro local: ya no cuentan.
    await sql(
      `UPDATE catalogo.unidad_inventario SET establecimiento_id = $2
        WHERE id IN (SELECT id FROM catalogo.unidad_inventario WHERE recurso_id = $1 LIMIT 2)`,
      [m.chairs.id, randomUUID()],
    );
    expect(await ids({ quantity: '9', type: 'furniture' })).toEqual([]);
    expect(await ids({ quantity: '8', type: 'furniture' })).toEqual([m.chairs.offerId]);
  });

  it('en un servicio cuentan cuántos atienden a la vez', async () => {
    const business = await seller(t, QUEVEDO);
    const truck = await business.published({ kind: 'LOGISTICS', quantity: 3, name: 'Transporte' });
    expect(await ids({ quantity: '3' })).toEqual([truck.offerId]);
    expect(await ids({ quantity: '4' })).toEqual([]);
  });

  it('por precio por hora publicado, con los extremos incluidos', async () => {
    const m = await market();
    expect(await ids({ maxPrice: '10' })).toEqual(sorted(m.big.offerId, m.chairs.offerId));
    expect(await ids({ minPrice: '10.00' })).toEqual(sorted(m.big.offerId, m.small.offerId));
    expect(await ids({ minPrice: '3', maxPrice: '19.99' })).toEqual([m.big.offerId]);
    expect(await ids({ maxPrice: '0.50' })).toEqual([]);
  });

  it('juntos', async () => {
    const m = await market();
    expect(await ids({ ...QUEVEDO, type: 'rooms', quantity: '20', minPrice: '5', maxPrice: '15' })).toEqual([m.big.offerId]);
    expect(await ids({ ...QUEVEDO, type: 'rooms', maxPrice: '5' })).toEqual([]);
    expect(await ids({ ...GUAYAQUIL, type: 'furniture' })).toEqual([]);
  });

  it('un suspendido no sale, ni buscando su ciudad', async () => {
    const m = await market();
    t.organizations.verify(m.quevedo.companyId, false);
    expect(await ids(QUEVEDO)).toEqual([]);
    expect(await ids({ maxPrice: '100' })).toEqual([m.small.offerId]);
  });

  it('filtros inválidos o incompletos: 400', async () => {
    const bad: Array<Record<string, string>> = [
      { city: '1205' },
      { country: 'EC', division: '12' },
      { quantity: '0' },
      { quantity: '1.5' },
      { quantity: 'diez' },
      { quantity: '1000000' },
      { minPrice: '-1' },
      { minPrice: '1e3' },
      { maxPrice: '1.234' },
      { minPrice: '20', maxPrice: '10' },
      { precio: '10' },
    ];
    for (const query of bad) {
      await t.anonymous().get(`/public/offers?${new URLSearchParams(query).toString()}`).expect(400);
    }
  });

  it('sin organizaciones, 503', async () => {
    await market();
    t.organizations.down = true;
    try {
      await t.anonymous().get(`/public/offers?${new URLSearchParams(QUEVEDO).toString()}`).expect(503);
      await t.anonymous().get('/public/offers?maxPrice=10').expect(503);
    } finally {
      t.organizations.down = false;
    }
  });

  it('«Ver más» con filtros no salta ni repite', async () => {
    const business = await seller(t, QUEVEDO);
    const resourceAt = async (price: string) => {
      const resourceId = randomUUID();
      const offerId = randomUUID();
      await sql(
        `INSERT INTO catalogo.recurso (id, empresa_id, establecimiento_id, clase, categoria_codigo, nombre, descripcion,
           cantidad, pais, zona_horaria, actualizado_en)
         VALUES ($1, $2, $3, 'LOGISTICS', 'TRANSPORT', 'Transporte', 'De prueba', 1, 'EC', 'America/Guayaquil', now())`,
        [resourceId, business.companyId, business.home.establishmentId],
      );
      // Todas con la misma fecha: el id desempata.
      await sql(
        `INSERT INTO catalogo.oferta_recurso (id, recurso_id, titulo, precio, moneda, minimo_horas, cancelacion, estado,
           publicada_en, actualizado_en)
         VALUES ($1, $2, 'Oferta', $3, 'USD', 1, 'FLEXIBLE', 'PUBLISHED', '2027-01-01T00:00:00Z', now())`,
        [offerId, resourceId, price],
      );
      return offerId;
    };
    const cheap: string[] = [];
    for (let i = 0; i < 45; i += 1) {
      cheap.push(await resourceAt('5.00'));
      if (i % 3 === 0) await resourceAt('50.00');
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    let parts = 0;
    do {
      const page = await search({ ...QUEVEDO, maxPrice: '10', ...(cursor ? { cursor } : {}) });
      seen.push(...page.items.map((i) => i.id));
      cursor = page.next ?? undefined;
      parts += 1;
    } while (cursor && parts < 10);
    expect(parts).toBe(3);
    expect(sorted(...seen)).toEqual(sorted(...cheap));
  });
});
