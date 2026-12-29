// R3 T448: marca verificado o suspendido **solo** el negocio inventado que el recorrido acaba de crear, directo en la
// base local (decidido por Anthony el 2026-12-28). La revisión real pide dos cuentas internas y aquí no se crean. Las
// reglas de la revisión se prueban en apps/svc-organizations/test/verification.int-spec.ts.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Solo contra esta PC: nunca se toca la base de otro entorno. */
export const isLocal = (baseURL: string) => ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname);

/**
 * R4 4A: da por vencido lo que el recorrido dejó guardado en un recurso suyo, para que no quede nada apartado. Solo en la
 * base local y solo de ese recurso. Devuelve cuántos había.
 */
export function expireHolds(resourceId: string): number {
  if (!UUID.test(resourceId)) throw new Error('El id del recurso no es válido');
  const sql = `WITH vencidas AS (UPDATE reservas.reserva SET estado = 'EXPIRED' WHERE recurso_id = '${resourceId}' AND estado = 'HELD' RETURNING id),
    anotadas AS (INSERT INTO reservas.reserva_historial (reserva_id, estado) SELECT id, 'EXPIRED' FROM vencidas RETURNING id)
    SELECT 'vencidas=' || count(*) FROM anotadas;`;
  const output = psql('sg_reservations', sql);
  return Number(/vencidas=(\d+)/.exec(output)?.[1] ?? Number.NaN);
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
