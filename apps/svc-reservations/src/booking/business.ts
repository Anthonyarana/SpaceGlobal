// R4 fase 7 (FR-020, FR-031, SC-005): qué reservas puede ver cada quien y si puede reservar a nombre de un negocio.
// Se pregunta a organizaciones en cada petición: quien sale deja de ver al momento.
import { type Booker, ReservationProblemCode } from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import type { Prisma } from '../generated/prisma/client.js';

type Memberships = Booker['memberships'];

export const isMember = (memberships: Memberships, companyId: string) =>
  memberships.some((m) => m.companyId === companyId.toLowerCase());
export const administers = (memberships: Memberships, companyId: string) =>
  memberships.some((m) => m.companyId === companyId.toLowerCase() && m.role === 'ADMINISTRATOR');

/**
 * Lo propio; lo que hizo a nombre de un negocio, mientras siga en él; y, si lo administra, todo lo hecho a nombre del
 * negocio.
 */
export function visibleTo(userId: string, memberships: Memberships): Prisma.BookingWhereInput {
  const member = memberships.map((m) => m.companyId);
  const admin = memberships.filter((m) => m.role === 'ADMINISTRATOR').map((m) => m.companyId);
  return {
    OR: [
      { userId, requesterCompanyId: null },
      { userId, requesterCompanyId: { in: member } },
      { requesterCompanyId: { in: admin } },
    ],
  };
}

const refused = (code: string, title: string) => new ProblemException({ status: 403, code, title });

/** Corta si no puede reservar a nombre del negocio por el que se preguntó. */
export function assertMayBook({ onBehalfOf }: Booker): void {
  if (onBehalfOf?.allowed) return;
  if (onBehalfOf?.reason === 'SUSPENDED') {
    throw refused(ReservationProblemCode.COMPANY_SUSPENDED, 'El negocio está suspendido y no puede reservar');
  }
  throw refused(ReservationProblemCode.NOT_AUTHORIZED_FOR_COMPANY, 'No puedes reservar a nombre de ese negocio');
}
