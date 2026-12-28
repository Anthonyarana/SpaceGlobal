// R3 T425: equipos, mobiliario, servicios y personal (spec 004, historia 2), con axe y desde 320 px. La cuenta y el
// negocio son reales. Para registrar hace falta un negocio verificado, y aquí no se crean cuentas internas en la base
// local: el catálogo responde con datos simulados (el servidor real se prueba en apps/svc-catalog/test).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { phonePhoto } from '../support/photo.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const PLACE = {
  id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
  name: 'Sede Centro',
  location: { country: 'EC', division: 'LOSRIOS', city: 'QUEVEDO' },
  address: 'Calle Uno 100',
  timeZone: 'America/Guayaquil',
  active: true,
  version: 1,
};

const WAREHOUSE = { ...PLACE, id: '0193f3a8-6b5e-7cc2-9a65-000000000002', name: 'Bodega Norte' };

interface Unit {
  id: string;
  code: string;
  establishmentId: string;
  establishmentName: string;
}

interface Movement {
  id: string;
  type: string;
  direction: null;
  reason: string;
  quantity: number;
  createdAt: string;
  by: string;
  note: string | null;
  from: string[];
  to: string | null;
  codes: string[];
}

interface Saved {
  id: string;
  kind: string;
  categoryCode: string;
  name: string;
  description: string;
  version: number;
  quantity: number;
  establishment: object;
  photos: object[];
}

/** Un catálogo en memoria para el recorrido. */
async function mockVerifiedCompany(page: Page, image: Buffer) {
  const resources: Saved[] = [];
  const units = new Map<string, Unit[]>();
  const movements: Movement[] = [];
  const stockOf = (id: string) => {
    const all = units.get(id) ?? [];
    const offered = all.filter((u) => u.establishmentName === PLACE.name).length;
    return { total: all.length, offered, elsewhere: all.length - offered };
  };
  /** Lo que hace el servidor de verdad con cada movimiento, en pequeño. */
  const move = (resourceId: string, input: Record<string, unknown>) => {
    const all = units.get(resourceId) ?? [];
    const quantity = input.quantity as number;
    let picked: Unit[];
    if (input.type === 'ENTRY') {
      picked = Array.from({ length: quantity }, (_, i) => ({
        id: randomUUID(),
        code: `SIL-${String(all.length + i + 1).padStart(4, '0')}`,
        establishmentId: PLACE.id,
        establishmentName: PLACE.name,
      }));
      all.push(...picked);
    } else {
      picked = all.filter((u) => u.establishmentName === PLACE.name).slice(-quantity);
      if (input.type === 'TRANSFER') for (const u of picked) Object.assign(u, { establishmentId: WAREHOUSE.id, establishmentName: WAREHOUSE.name });
      else units.set(resourceId, all.filter((u) => !picked.includes(u)));
    }
    movements.unshift({
      id: input.id as string,
      type: input.type as string,
      direction: null,
      reason: input.reason as string,
      quantity,
      createdAt: new Date().toISOString(),
      by: 'Ana Pérez',
      note: (input.note as string | undefined) ?? null,
      from: input.type === 'TRANSFER' ? [PLACE.name] : [],
      to: input.type === 'TRANSFER' ? WAREHOUSE.name : null,
      codes: picked.slice(0, 20).map((u) => u.code),
    });
  };
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}\/establishments$/, (route) =>
    route.fulfill({ json: [PLACE, WAREHOUSE] }),
  );
  await page.route(/\/api\/catalog\/companies\/[^/]+\/units\/[^/]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const { code } = route.request().postDataJSON() as { code: string };
    const all = [...units.values()].flat();
    if (all.some((u) => u.id !== id && u.code.toLowerCase() === code.toLowerCase())) {
      return route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'about:blank', title: 'x', status: 409, code: 'CODE_TAKEN', correlationId: id }),
      });
    }
    const unit = all.find((u) => u.id === id) as { code: string };
    unit.code = code;
    return route.fulfill({ json: unit });
  });
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources(\/.*)?(\?.*)?$/, (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const [, id, part, photoId, size] = (url.pathname.split('/resources')[1] ?? '').split('/');
    const resource = resources.find((r) => r.id === id);
    if (size && part !== 'movements') return route.fulfill({ contentType: 'image/jpeg', body: image });
    if (!id && method === 'GET') {
      const items = resources.map((r) => ({
        id: r.id,
        kind: r.kind,
        categoryCode: r.categoryCode,
        name: r.name,
        establishmentName: PLACE.name,
        establishmentActive: true,
        photo: r.photos[0] ?? null,
        photoCount: r.photos.length,
        quantity: units.get(r.id)?.length ?? r.quantity,
      }));
      return route.fulfill({ json: { items } });
    }
    if (!id) {
      const { establishmentId: _, ...body } = request.postDataJSON() as Saved & { establishmentId: string };
      const saved: Saved = {
        ...body,
        version: 1,
        establishment: { id: PLACE.id, name: PLACE.name, active: true, ...PLACE.location, timeZone: PLACE.timeZone },
        photos: [],
      };
      resources.push(saved);
      if (saved.kind === 'FURNITURE') {
        units.set(
          saved.id,
          Array.from({ length: saved.quantity }, (_, i) => ({
            id: randomUUID(),
            code: `SIL-${String(i + 1).padStart(4, '0')}`,
            establishmentId: PLACE.id,
            establishmentName: PLACE.name,
          })),
        );
      }
      return route.fulfill({ status: 201, json: saved });
    }
    if (!resource) return route.fulfill({ status: 404, json: {} });
    if (part === 'units') {
      const at = Number(url.searchParams.get('page'));
      const all = units.get(resource.id) ?? [];
      return route.fulfill({
        json: { items: all.slice((at - 1) * 50, at * 50), total: all.length, page: at, pageSize: 50 },
      });
    }
    if (part === 'movements') {
      if (method === 'GET') {
        return route.fulfill({ json: { items: movements, total: movements.length, page: 1, pageSize: 20 } });
      }
      if (method === 'DELETE') {
        const movement = movements.find((m) => m.id === photoId);
        if (movement) movement.note = null;
        return route.fulfill({ status: 204 });
      }
      move(resource.id, request.postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 201, json: { offerPaused: false, stock: stockOf(resource.id) } });
    }
    if (photoId && method === 'PUT') {
      const photo = { id: photoId, altText: '', width: 480, height: 320 };
      resource.photos.push(photo);
      return route.fulfill({ status: 201, json: photo });
    }
    const stock = units.has(resource.id) ? stockOf(resource.id) : undefined;
    return route.fulfill({ json: { ...resource, ...(stock ? { quantity: stock.total, stock } : {}) } });
  });
}

/** Una entrada de 10, una baja de 1, un traslado y el historial. */
async function inventory(page: Page, check: () => Promise<void>) {
  const form = page.getByRole('form', { name: 'Registrar un movimiento' });
  const stock = page.getByRole('region', { name: 'Existencias' });
  const history = page.getByRole('region', { name: 'Historial' });
  const review = form.getByRole('group', { name: 'Revisa antes de guardar' });
  await expect(history.getByText('Todavía no hay movimientos.')).toBeVisible();

  await form.getByLabel(/^Movimiento/).selectOption({ label: 'Entrada' });
  await form.getByLabel(/^Cuántas unidades/).fill('1,5');
  await form.getByLabel(/^Motivo/).selectOption({ label: 'Compra' });
  await form.getByRole('button', { name: 'Revisar' }).press('Enter');
  await expect(form.getByLabel(/^Cuántas unidades/)).toBeFocused();
  await check();
  await form.getByLabel(/^Cuántas unidades/).fill('10');
  await form.getByRole('button', { name: 'Revisar' }).press('Enter');
  await expect(review).toBeFocused();
  await expect(review).toContainText('Hay: 60 → 70');
  await check();
  await review.getByRole('button', { name: 'Guardar movimiento' }).press('Enter');
  await expect(form.getByRole('status')).toHaveText('Movimiento registrado.');
  await expect(stock).toContainText('70');

  await form.getByLabel(/^Movimiento/).selectOption({ label: 'Baja' });
  await form.getByLabel(/^Cuántas unidades/).fill('71');
  await form.getByLabel(/^Motivo/).selectOption({ label: 'Daño' });
  await form.getByRole('button', { name: 'Revisar' }).click();
  await expect(form.getByText('En Sede Centro hay 70.', { exact: false })).toBeVisible();
  await check();
  await form.getByLabel(/^Cuántas unidades/).fill('1');
  await form.getByLabel(/^Nota/).fill('Pata rota');
  await form.getByRole('button', { name: 'Revisar' }).click();
  await review.getByRole('button', { name: 'Guardar movimiento' }).click();
  await expect(history).toContainText('Baja de 1 unidad por daño');

  await form.getByLabel(/^Movimiento/).selectOption({ label: 'Traslado' });
  await form.getByLabel(/^Llevar a/).selectOption({ label: WAREHOUSE.name });
  await form.getByLabel(/^Cuántas unidades/).fill('10');
  await form.getByLabel(/^Motivo/).selectOption({ label: 'Cambio de lugar' });
  await form.getByRole('button', { name: 'Revisar' }).click();
  await review.getByRole('button', { name: 'Guardar movimiento' }).click();
  await expect(stock).toContainText('10 están en otro local y no se ofrecen.');
  await form.getByLabel(/^Movimiento/).selectOption({ label: 'Salida' });
  await form.getByLabel('Elegir cuáles').check();
  await expect(form.getByRole('checkbox').first()).toBeVisible();
  await check();

  await history.getByRole('button', { name: /^Quitar la nota/ }).press('Enter');
  await expect(history.getByRole('group', { name: 'Quitar la nota' })).toBeFocused();
  await check();
  await history.getByRole('button', { name: 'Sí, quitar la nota' }).press('Enter');
  await expect(history.getByRole('status')).toHaveText('Se quitó la nota.');
  await expect(history).not.toContainText('Pata rota');
  await check();
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `unidades.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  await page.getByRole('link', { name: 'Volver al negocio' }).click();
  await mockVerifiedCompany(page, await phonePhoto(page, 64, 64));
  await page.reload();
  await page.getByRole('link', { name: 'Mis recursos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis recursos' })).toBeVisible();

  const register = 'Registrar equipo, mobiliario, servicio o personal';
  await page.getByRole('link', { name: register }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Registrar un recurso' })).toBeVisible();
  await page.getByLabel(/^Clase/).selectOption({ label: 'Mobiliario' });
  // Real: los tipos vienen del catálogo.
  await page.getByLabel(/^Tipo/).selectOption({ label: 'Sillas' });
  await page.getByLabel(/^Establecimiento/).selectOption({ label: PLACE.name });
  await page.getByLabel(/^Nombre/).fill('Silla de oficina');
  await page.getByLabel(/^Descripción/).fill('Con ruedas y apoyo para los brazos.');
  await page.getByLabel(/^Cantidad de unidades/).fill('1.000');
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByLabel(/^Cantidad de unidades/)).toBeFocused();
  await check();
  await page.getByLabel(/^Cantidad de unidades/).fill('60');
  const photo = await phonePhoto(page, 800, 600);
  await page.getByLabel('Elegir fotos').setInputFiles({ name: 'silla.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByRole('img', { name: /Foto nueva/ })).toBeVisible();
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByText('Se guardó el recurso en borrador.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unidades' }).getByText('SIL-0001', { exact: true })).toBeVisible();
  await expect(page.getByText('Página 1 de 2')).toBeVisible();
  await check();
  await inventory(page, check);

  await page.getByRole('button', { name: 'Siguiente', exact: true }).press('Enter');
  await expect(page.getByRole('region', { name: 'Unidades' }).getByText('SIL-0051', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Unidades' })).toBeFocused();

  await page.getByRole('button', { name: 'Cambiar el código de SIL-0051' }).press('Enter');
  const code = page.getByLabel('Código nuevo de SIL-0051');
  await expect(code).toBeFocused();
  await code.fill('sil-0001');
  await code.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Ya hay otra unidad');
  await expect(code).toHaveValue('sil-0001');
  await check();
  await code.fill('Silla de la entrada principal número 1');
  await code.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Cambiar el código de Silla de la entrada principal número 1' }),
  ).toBeFocused();
  await check();

  await page.getByRole('link', { name: 'Volver a mis recursos' }).click();
  await expect(page.getByText('69 unidades')).toBeVisible();
  await page.getByRole('link', { name: register }).click();
  await page.getByLabel(/^Clase/).selectOption({ label: 'Personal técnico' });
  await page.getByLabel(/^Tipo/).selectOption({ label: 'Sonidista' });
  await page.getByLabel(/^Establecimiento/).selectOption({ label: PLACE.name });
  await page.getByLabel(/^Nombre/).fill('Sonido para eventos');
  await page.getByLabel(/^Descripción/).fill('Manejo de parlantes y micrófonos.');
  await page.getByLabel(/^Cuántos puede atender/).fill('2');
  await expect(page.getByText(/No escribas nombres ni datos de personas/)).toBeVisible();
  await check();
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByText('Se guardó el recurso en borrador.')).toBeVisible();
  await expect(page.locator('[data-drawing="SOUND_TECHNICIAN"]')).toBeVisible();
  await check();

  await page.getByRole('link', { name: 'Volver a mis recursos' }).click();
  await expect(page.getByText('Atiende 2 a la vez')).toBeVisible();
  await expect(page.locator('[data-drawing="SOUND_TECHNICIAN"]')).toBeVisible();
  await check();
}

test.describe('Equipos, mobiliario, servicios y personal', () => {
  // Recorridos largos: en una PC lenta pasan del minuto.
  test.slow();
  test('sillas con sus códigos y un sonidista sin foto', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
