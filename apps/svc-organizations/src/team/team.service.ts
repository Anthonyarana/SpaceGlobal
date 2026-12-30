// R2 T193 y T194: equipo, papeles, retiros y salidas (FR-020, FR-021, FR-037 a FR-039). Cada cambio bloquea la fila
// del negocio y vuelve a leer las pertenencias, así que dos cambios a la vez no lo dejan sin quien administre
// (research.md §9). La pertenencia no se borra: se cierra con `hasta` y `motivo_fin`.
import { Injectable } from '@nestjs/common';
import { CompanyProblemCode, type CompanyRole, type DisplayedUser, type Member, type RoleChange } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { ActivityService } from '../activity/activity.service.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { cancelPendingOf, lockCompany } from '../invitations/invitations.repository.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Máximo que acepta identidad en una consulta. */
const DISPLAY_BATCH = 200;
const ADMIN = 'ADMINISTRADORA';

const toRole = (value: string): CompanyRole => (value === ADMIN ? 'ADMINISTRATOR' : 'MEMBER');
const fromRole = (value: CompanyRole) => (value === 'ADMINISTRATOR' ? ADMIN : 'MIEMBRO');

const problem = (status: number, code: string, title: string) => new ProblemException({ status, code, title });
const lastAdministrator = () =>
  problem(409, CompanyProblemCode.LAST_ADMINISTRATOR, 'El negocio necesita a alguien que lo administre');
const forbidden = () => problem(403, CompanyProblemCode.FORBIDDEN_ROLE, 'No puedes hacerlo');
const versionConflict = () => problem(409, CompanyProblemCode.VERSION_CONFLICT, 'Los datos cambiaron');

interface Row {
  id: string;
  userId: string;
  role: string;
  since: Date;
  version: number;
  canBook: boolean;
}

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
    private readonly activity: ActivityService,
  ) {}

  async list(userId: string, companyId: string, myRole: CompanyRole): Promise<Member[]> {
    const rows = await this.prisma.member.findMany({
      where: { companyId, until: null },
      orderBy: [{ since: 'asc' }, { id: 'asc' }],
    });
    const users = await this.display(userId, myRole, rows);
    return rows.map((row) => this.present(row, userId, users, myRole));
  }

  async changeRole(userId: string, companyId: string, memberId: string, input: RoleChange): Promise<Member> {
    const target = await this.find(companyId, memberId);
    if (target.userId === userId) throw forbidden();
    // Los nombres se piden antes: si identidad no responde, no se cambia nada.
    const users = await this.display(userId, 'ADMINISTRATOR', [target]);
    const role = fromRole(input.role);

    const updated = await this.locked(companyId, userId, async (tx, actor) => {
      if (actor.role !== ADMIN) throw forbidden();
      const current = await this.active(tx, companyId, memberId);
      if (current.version !== input.version) throw versionConflict();
      if (current.role === role) return current;
      if (current.role === ADMIN) await this.assertAnotherAdministrator(tx, companyId);
      // El permiso de reservar no sobrevive a un cambio de papel: quien vuelve a ser miembro empieza sin él.
      const data = { role, canBook: false, version: { increment: 1 } };
      const row = await tx.member.update({ where: { id: memberId }, data });
      await this.activity.record(
        { type: 'PAPEL_CAMBIADO', actorUserId: userId, companyId, objectId: memberId, detail: { papel: role } },
        tx,
      );
      if (current.role === ADMIN) await this.cancelInvitations(tx, companyId, current.userId, userId, 'PAPEL_CAMBIADO');
      return row;
    });
    return this.present(updated, userId, users, 'ADMINISTRATOR');
  }

  /** R4 (FR-020): autorizar a un miembro a reservar a nombre del negocio, o quitárselo. Repetible. */
  async permitBooking(userId: string, companyId: string, memberId: string, canBook: boolean): Promise<Member> {
    const target = await this.find(companyId, memberId);
    const users = await this.display(userId, 'ADMINISTRATOR', [target]);
    const updated = await this.locked(companyId, userId, async (tx, actor) => {
      if (actor.role !== ADMIN) throw forbidden();
      const current = await this.active(tx, companyId, memberId);
      if (current.role === ADMIN) {
        throw problem(409, CompanyProblemCode.ADMINISTRATOR, 'Quien administra ya puede reservar por su papel');
      }
      if (current.canBook === canBook) return current;
      // No toca la versión: no estorba a un cambio de papel abierto en otra pantalla.
      const row = await tx.member.update({ where: { id: memberId }, data: { canBook } });
      await this.activity.record(
        {
          type: 'PERMISO_RESERVAR',
          actorUserId: userId,
          companyId,
          objectId: memberId,
          detail: { puedeReservar: canBook },
        },
        tx,
      );
      return row;
    });
    return this.present(updated, userId, users, 'ADMINISTRATOR');
  }

  async remove(userId: string, companyId: string, memberId: string): Promise<void> {
    await this.locked(companyId, userId, async (tx, actor) => {
      if (actor.role !== ADMIN) throw forbidden();
      const target = await this.active(tx, companyId, memberId);
      // Para irse por cuenta propia está "salir".
      if (target.userId === userId) throw forbidden();
      await this.end(tx, companyId, target, userId, 'RETIRADO');
    });
  }

  async leave(userId: string, companyId: string): Promise<void> {
    await this.locked(companyId, userId, (tx, actor) => this.end(tx, companyId, actor, userId, 'SALIO'));
  }

  /** Con la fila del negocio bloqueada, y la pertenencia de quien actúa leída después del bloqueo. */
  private locked<T>(companyId: string, userId: string, work: (tx: PrismaTx, actor: Row) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const actor = await tx.member.findFirst({ where: { companyId, userId, until: null } });
      if (!actor) throw Problems.notFound();
      return work(tx, actor);
    });
  }

  private async end(tx: PrismaTx, companyId: string, target: Row, by: string, reason: 'RETIRADO' | 'SALIO') {
    if (target.role === ADMIN) await this.assertAnotherAdministrator(tx, companyId);
    await tx.member.update({
      where: { id: target.id },
      data: { until: new Date(), endReason: reason, endedBy: by, version: { increment: 1 } },
    });
    const type = reason === 'SALIO' ? 'MIEMBRO_SALIO' : 'ACCESO_RETIRADO';
    await this.activity.record({ type, actorUserId: by, companyId, objectId: target.id }, tx);
    await this.cancelInvitations(tx, companyId, target.userId, by, type);
  }

  /** FR-046: en la misma transacción, los enlaces pendientes que creó dejan de servir. */
  private async cancelInvitations(
    tx: PrismaTx,
    companyId: string,
    createdBy: string,
    by: string,
    cause: 'ACCESO_RETIRADO' | 'MIEMBRO_SALIO' | 'PAPEL_CAMBIADO',
  ): Promise<void> {
    for (const id of await cancelPendingOf(tx, companyId, createdBy, by, new Date())) {
      await this.activity.record(
        {
          type: 'INVITACION_CANCELADA',
          actorUserId: by,
          companyId,
          objectId: id,
          reason: 'CREADORA_DEJO_DE_ADMINISTRAR',
          detail: { causa: cause },
        },
        tx,
      );
    }
  }

  /** Se llama antes de quitarle el papel a quien administra. */
  private async assertAnotherAdministrator(tx: PrismaTx, companyId: string): Promise<void> {
    const administrators = await tx.member.count({ where: { companyId, role: ADMIN, until: null } });
    if (administrators < 2) throw lastAdministrator();
  }

  /** Solo dentro del negocio de la ruta: el miembro de otro no existe para quien pregunta. */
  private async find(companyId: string, memberId: string): Promise<Row> {
    return this.active(this.prisma, companyId, memberId);
  }

  private async active(client: PrismaTx | PrismaService, companyId: string, memberId: string): Promise<Row> {
    const row = UUID.test(memberId)
      ? await client.member.findFirst({ where: { id: memberId, companyId, until: null } })
      : null;
    if (!row) throw Problems.notFound();
    return row;
  }

  private async display(requesterUserId: string, myRole: CompanyRole, rows: Row[]) {
    const fields: ('name' | 'email')[] = myRole === 'ADMINISTRATOR' ? ['name', 'email'] : ['name'];
    const users = new Map<string, DisplayedUser>();
    for (let i = 0; i < rows.length; i += DISPLAY_BATCH) {
      const found = await this.identity.displayUsers({
        requesterUserId,
        purpose: 'TEAM',
        fields,
        userIds: rows.slice(i, i + DISPLAY_BATCH).map((r) => r.userId),
      });
      for (const user of found) users.set(user.userId, user);
    }
    return users;
  }

  private present(row: Row, userId: string, users: Map<string, DisplayedUser>, myRole: CompanyRole): Member {
    const user = users.get(row.userId);
    return {
      id: row.id,
      name: user?.name ?? '',
      ...(user?.email ? { email: user.email } : {}),
      role: toRole(row.role),
      since: row.since.toISOString(),
      isMe: row.userId === userId,
      version: row.version,
      ...(myRole === 'ADMINISTRATOR' ? { canBook: row.role === ADMIN || row.canBook } : {}),
    };
  }
}
