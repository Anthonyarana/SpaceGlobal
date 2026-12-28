// R3 T423 (spec 004, FR-004): los códigos de las unidades. Son únicos en el negocio sin distinguir mayúsculas. Todo lo
// que escribe códigos toma antes el turno del negocio, así dos registros a la vez no eligen el mismo.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

/** Guardar 1000 unidades, o esperar el turno, puede pasar de los 5 segundos de serie (SC-002). */
export const LONG_TRANSACTION = { maxWait: 10_000, timeout: 60_000 };

/** El comienzo del código según la categoría. */
const PREFIX: Record<string, string> = {
  PROJECTOR: 'PRO',
  SPEAKER: 'PAR',
  SCREEN: 'PAN',
  MICROPHONE: 'MIC',
  CHAIR: 'SIL',
  TABLE: 'MES',
  TENT: 'CAR',
  STAGE: 'TAR',
};

export const codeKey = (code: string) => code.toLocaleLowerCase('es');

/** Turno del negocio para escribir códigos; se suelta al terminar la transacción. */
export async function lockCodes(tx: PrismaTx, companyId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${companyId}, 0))`;
}

interface Owner {
  resourceId: string;
  companyId: string;
  establishmentId: string;
  categoryCode: string;
}

/**
 * Crea las unidades con códigos como SIL-0001, saltando los que el negocio ya usa (también los de las retiradas).
 * Devuelve las creadas. Va con el turno del negocio tomado.
 */
export async function createUnits(tx: PrismaTx, owner: Owner, quantity: number) {
  const { categoryCode, ...ids } = owner;
  const prefix = PREFIX[categoryCode] ?? 'UNI';
  const used = await tx.inventoryUnit.findMany({
    where: { companyId: owner.companyId, codeKey: { startsWith: codeKey(`${prefix}-`) } },
    select: { codeKey: true },
  });
  const taken = new Set(used.map((u) => u.codeKey));
  // El lugar en la lista sigue al de la última que tuvo el recurso.
  const last = await tx.inventoryUnit.aggregate({ where: { resourceId: owner.resourceId }, _max: { number: true } });
  const first = (last._max.number ?? 0) + 1;
  const units = [];
  for (let n = 1; units.length < quantity; n++) {
    const code = `${prefix}-${String(n).padStart(4, '0')}`;
    if (!taken.has(codeKey(code))) units.push({ ...ids, code, codeKey: codeKey(code), number: first + units.length });
  }
  return tx.inventoryUnit.createManyAndReturn({ data: units, select: { id: true, establishmentId: true } });
}
