// R4 fase 5: las llamadas de catálogo y organizaciones para pedir permiso, y lo que queda anotado.
import type pg from 'pg';
import { CATALOG_TOKEN, ORGANIZATIONS_TOKEN } from './reservations-app.js';
import type request from 'supertest';
import type { App } from './booking-support.js';

type Sent = request.Test;

/** Lo que puede traer una respuesta de estas rutas (y el detalle de una reserva). */
interface Body {
  changeId: string;
  version: number;
  code: string;
  status: string;
  current: { total: number; bookings: Array<{ id: string; from: string; to: string; quantity: number }> };
  history: Array<{ status: string }>;
}
export const read = (response: { body: unknown }) => response.body as Body;
interface Changes {
  post(path: string, body: object, token?: string): Sent;
  version(resourceId: string): Promise<number>;
  resource(resourceId: string, kind: 'MOVE' | 'ARCHIVE' | 'CAPACITY', value?: number): Sent;
  units(resourceId: string, unitIds: string[], remainingUnitIds: string[]): Promise<request.Response>;
  quantity(resourceId: string, value: number): Promise<request.Response>;
  establishment(establishmentId: string, kind?: 'DEACTIVATE' | 'TIME_ZONE'): Sent;
  finish(changeId: string, applied?: boolean, token?: string): Sent;
}

export function changes(t: App): Changes {
  const post = (path: string, body: object, token = CATALOG_TOKEN) =>
    t.internal().post(`/internal/changes/${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const version = async (resourceId: string) => read(await post('version', { scope: { resourceId } })).version;
  return {
    post,
    version,
    /** Lo que pide el catálogo sobre un recurso; `value`, en aforo y cantidad. */
    resource: (resourceId: string, kind: 'MOVE' | 'ARCHIVE' | 'CAPACITY', value?: number) =>
      post('prepare', { scope: { resourceId }, kind, ...(value === undefined ? {} : { value }) }),
    units: async (resourceId: string, unitIds: string[], remainingUnitIds: string[]) =>
      post('prepare', {
        scope: { resourceId },
        kind: 'UNITS_REMOVED',
        unitIds,
        remainingUnitIds,
        seenVersion: await version(resourceId),
      }),
    quantity: async (resourceId: string, value: number) =>
      post('prepare', { scope: { resourceId }, kind: 'QUANTITY', value, seenVersion: await version(resourceId) }),
    /** Lo que pide organizaciones sobre un establecimiento. */
    establishment: (establishmentId: string, kind: 'DEACTIVATE' | 'TIME_ZONE' = 'DEACTIVATE') =>
      post('prepare', { scope: { establishmentId }, kind }, ORGANIZATIONS_TOKEN),
    finish: (changeId: string, applied = true, token = CATALOG_TOKEN) => post('finish', { changeId, applied }, token),
  };
}

export async function control(db: pg.Client, scopeId: string) {
  const { rows } = await db.query<{ version: number; left: number | null }>(
    `SELECT version, extract(epoch FROM vedado_hasta - clock_timestamp())::float AS left
       FROM reservas.control WHERE ambito_id = $1`,
    [scopeId],
  );
  return rows[0];
}

/** Como si hubieran pasado los 60 segundos. */
export const endVeto = (db: pg.Client, scopeId: string) =>
  db.query(`UPDATE reservas.control SET vedado_hasta = clock_timestamp() - interval '1 second' WHERE ambito_id = $1`, [
    scopeId,
  ]);

/** Una reserva metida a mano, para lo que la API todavía no crea: confirmada o ya terminada. */
export const insertBooking = (
  db: pg.Client,
  data: { id: string; resourceId: string; establishmentId: string; fromHours: number; toHours: number },
) =>
  db.query(
    `INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
       inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria)
     VALUES ($1, $2, $1, $1, $3, $1, 'CONFIRMED', 'Sala de pruebas',
       clock_timestamp() + make_interval(hours => $4), clock_timestamp() + make_interval(hours => $5),
       1, 10, 10, '[]', 'USD', 'FLEXIBLE', 0, 'EC', 'America/Guayaquil')`,
    [data.id, data.resourceId, data.establishmentId, data.fromHours, data.toHours],
  );
