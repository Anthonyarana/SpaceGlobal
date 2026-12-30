// R3 T448: marca verificado o suspendido **solo** el negocio inventado que el recorrido acaba de crear, directo en la
// base local (decidido por Anthony el 2026-12-28). La revisión real pide dos cuentas internas y aquí no se crean. Las
// reglas de la revisión se prueban en apps/svc-organizations/test/verification.int-spec.ts.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Solo contra esta PC: nunca se toca la base de otro entorno. */
export const isLocal = (baseURL: string) => ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname);

/** R4 6A: cuántos cobros aprobados tiene una reserva en finanzas. Pagar varias veces debe dejar uno. */
export function approvedCharges(bookingId: string): number {
  if (!UUID.test(bookingId)) throw new Error('El id de la reserva no es válido');
  const sql = `SELECT 'cobros=' || count(*) FROM pagos.pago WHERE reserva_id = '${bookingId}' AND estado = 'APPROVED';`;
  return Number(/cobros=(\d+)/.exec(psql('sg_finance', sql))?.[1] ?? Number.NaN);
}

function psql(database: string, sql: string): string {
  const direct = process.env['E2E_PSQL'];
  if (direct) {
    // E2E_PSQL apunta a la base de organizaciones; las demás están en el mismo servidor.
    const url = new URL(direct);
    url.pathname = `/${database}`;
    return execFileSync('psql', [url.toString(), '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  }
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', '-u', 'postgres', 'postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql],
    { encoding: 'utf8', cwd: fileURLToPath(new URL('../../..', import.meta.url)) },
  );
}

export function setVerification(companyId: string, status: 'VERIFICADA' | 'SUSPENDIDA') {
  if (!UUID.test(companyId)) throw new Error('El id del negocio no es válido');
  // Sin los disparadores de la revisión, y de ese negocio nada más.
  const sql = `SET session_replication_role = replica; UPDATE proveedores.expediente SET estado = '${status}' WHERE empresa_id = '${companyId}';`;
  const output = psql('sg_organizations', sql);
  if (!output.includes('UPDATE 1')) throw new Error(`No se cambió el expediente del negocio: ${output}`);
}

/** R4 6A: cuántas devoluciones tiene una reserva en finanzas. */
export function refundsOf(bookingId: string): number {
  if (!UUID.test(bookingId)) throw new Error('El id de la reserva no es válido');
  const sql = `SELECT 'devoluciones=' || count(*) FROM pagos.devolucion WHERE reserva_id = '${bookingId}';`;
  return Number(/devoluciones=(\d+)/.exec(psql('sg_finance', sql))?.[1] ?? Number.NaN);
}

/**
 * R4 T564: el aviso de suspensión que organizaciones escribe al suspender de verdad (reviews.service.ts). Con él,
 * reservas anula lo confirmado y lo devuelve. Solo del negocio inventado del recorrido.
 */
export function announceSuspension(companyId: string) {
  if (!UUID.test(companyId)) throw new Error('El id del negocio no es válido');
  const sql = `INSERT INTO organizacion.evento_outbox (tipo, version, empresa_id, datos)
    VALUES ('company.suspended', 1, '${companyId}', jsonb_build_object('companyId', '${companyId}'));`;
  const output = psql('sg_organizations', sql);
  if (!output.includes('INSERT 0 1')) throw new Error(`No se dejó el aviso de suspensión: ${output}`);
}
