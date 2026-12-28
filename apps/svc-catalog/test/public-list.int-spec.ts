// R3 T441: «Ver más» (spec 004, FR-031). Se revisan como mucho 200 por parte, y ninguna oferta visible se salta ni se
// repite. Las filas se siembran directo en la base: son cientos.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startCatalogApp } from './catalog-app.js';
import { sql } from './offers-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
beforeEach(() => sql('DELETE FROM catalogo.oferta_recurso'));

interface Company {
  companyId: string;
  establishmentId: string;
}
async function company(visible: boolean): Promise<Company> {
  const business = t.business({ verified: visible });
  const place = business.place();
  await sql('INSERT INTO catalogo.perfil_publico (empresa_id, nombre_publico, actualizado_en) VALUES ($1, $2, now())', [
    business.companyId,
    'Negocio de prueba',
  ]);
  return { companyId: business.companyId, establishmentId: place.establishmentId };
}

const BASE = Date.parse('2027-01-01T00:00:00.000Z');
/** Publica una oferta `minutes` después de la base. Devuelve su id. */
async function publish(owner: Company, minutes: number): Promise<string> {
  const resourceId = randomUUID();
  const offerId = randomUUID();
  await sql(
    `INSERT INTO catalogo.recurso (id, empresa_id, establecimiento_id, clase, categoria_codigo, nombre, descripcion,
       cantidad, pais, zona_horaria, actualizado_en)
     VALUES ($1, $2, $3, 'LOGISTICS', 'TRANSPORT', 'Transporte', 'De prueba', 1, 'EC', 'America/Guayaquil', now())`,
    [resourceId, owner.companyId, owner.establishmentId],
  );
  await sql(
    `INSERT INTO catalogo.oferta_recurso (id, recurso_id, titulo, precio, moneda, minimo_horas, cancelacion, estado,
       publicada_en, actualizado_en)
     VALUES ($1, $2, 'Oferta', 5.00, 'USD', 1, 'FLEXIBLE', 'PUBLISHED', $3, now())`,
    [offerId, resourceId, new Date(BASE + minutes * 60_000)],
  );
  return offerId;
}

const part = async (cursor?: string) =>
  (await t.anonymous().get(`/public/offers${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`).expect(200)).body as {
    items: Array<{ id: string }>;
    next: string | null;
  };

/** Pulsa «Ver más» hasta el final. */
async function walk(between?: (index: number) => Promise<void>) {
  const parts: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await part(cursor);
    parts.push(page.items.map((i) => i.id));
    cursor = page.next ?? undefined;
    await between?.(parts.length);
  } while (cursor && parts.length < 50);
  return parts;
}

describe('«Ver más»', () => {
  it('visibles y ocultas intercaladas, con la misma fecha: todas, una vez, de la más reciente a la más antigua', async () => {
    const shown = await company(true);
    const hidden = await company(false);
    const expected: Array<{ id: string; minutes: number }> = [];
    for (let i = 0; i < 70; i += 1) {
      // De dos en dos comparten fecha: el id desempata.
      const minutes = Math.floor(i / 2);
      if (i % 3 === 0) await publish(hidden, minutes);
      else expected.push({ id: await publish(shown, minutes), minutes });
    }
    expected.sort((a, b) => b.minutes - a.minutes || (a.id < b.id ? 1 : -1));
    const parts = await walk();
    expect(parts.flat()).toEqual(expected.map((e) => e.id));
    expect(parts.every((p) => p.length <= 20)).toBe(true);
    expect(parts[0]).toHaveLength(20);
  });

  it('más de 200 ocultas seguidas: una parte puede llegar vacía y aun así seguir', async () => {
    const shown = await company(true);
    const hidden = await company(false);
    const old = await publish(shown, 0);
    for (let i = 1; i <= 230; i += 1) await publish(hidden, i);
    const recent = await publish(shown, 1000);
    t.organizations.visibility.length = 0;
    const parts = await walk();
    expect(parts.flat()).toEqual([recent, old]);
    expect(parts.length).toBeGreaterThan(1);
    expect(Math.max(...t.organizations.visibility)).toBeLessThanOrEqual(100);
  });

  it('lo publicado entre dos partes no mueve las siguientes', async () => {
    const shown = await company(true);
    const before: string[] = [];
    for (let i = 0; i < 45; i += 1) before.unshift(await publish(shown, i));
    const parts = await walk(async (index) => {
      if (index === 1) await publish(shown, 5000);
    });
    expect(parts.flat()).toEqual(before);
  });

  it('sin nada publicado, sin cursor', async () => {
    expect(await part()).toEqual({ items: [], next: null });
  });
});
