// R2B fase 3B (spec 003, US7): roles internos. Ninguno se borra; el de administrador general no se toca y el de cliente
// ni se muestra. La base repite estas reglas. Cada petición lee los permisos de nuevo: un cambio rige de inmediato.
import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type CreateRole,
  type Permission,
  type InternalRole,
  type RoleLevel,
  RoleProblemCode,
  type UpdateRole,
} from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { asAdministrator } from './as-administrator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = 'ADMIN_GENERAL';
const CLIENT = 'CLIENTE';

const conflict = (code: string, title: string) => new ProblemException({ status: 409, code, title });
const protectedRole = () => conflict(RoleProblemCode.ROLE_PROTECTED, 'Ese rol no se cambia ni se desactiva');
const changed = () => conflict(RoleProblemCode.ROLE_CHANGED, 'Otra persona cambió ese rol');
const nameTaken = () => conflict(RoleProblemCode.ROLE_NAME_TAKEN, 'Ya hay un rol con ese nombre');

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<InternalRole[]> {
    const roles = await this.prisma.role.findMany({
      where: { code: { not: CLIENT } },
      include: { permissions: { select: { permission: { select: { code: true } } } } },
    });
    const holders = await this.prisma.userRole.findMany({
      where: { validUntil: null, validFrom: { lte: this.clock.now() }, user: { userType: 'INTERNO', status: 'ACTIVO' } },
      select: { roleId: true, userId: true },
      distinct: ['roleId', 'userId'],
    });
    const people = new Map<string, number>();
    for (const holder of holders) people.set(holder.roleId, (people.get(holder.roleId) ?? 0) + 1);
    return roles
      .map((r): InternalRole => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description ?? '',
        level: r.level as RoleLevel,
        active: r.active,
        protected: r.code === ADMIN,
        permissions: r.permissions.map((p) => p.permission.code as Permission).sort(),
        people: people.get(r.id) ?? 0,
        version: r.version,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  create(actorId: string, input: CreateRole): Promise<{ id: string }> {
    return this.change(actorId, async (tx) => {
      await this.freeName(tx, input.name, null);
      const role = await tx.role.create({
        data: {
          // Un código propio, que no cambia aunque cambie el nombre.
          code: `R_${randomBytes(8).toString('hex').toUpperCase()}`,
          name: input.name,
          level: input.level,
          description: input.description || null,
        },
        select: { id: true, code: true },
      });
      await this.setPermissions(tx, role.id, input.permissions, []);
      await this.log(tx, ActivityAction.ROLE_CREATED, actorId, role.code, { agregados: input.permissions, quitados: [] });
      return { id: role.id };
    });
  }

  update(actorId: string, id: string, input: UpdateRole): Promise<void> {
    return this.change(actorId, async (tx) => {
      const role = await this.editable(tx, id, input.version);
      await this.freeName(tx, input.name, id);
      const have = role.permissions.map((p) => p.permission.code);
      const added = input.permissions.filter((code) => !have.includes(code));
      const removed = have.filter((code) => !(input.permissions as string[]).includes(code));
      await tx.role.update({
        where: { id },
        data: {
          name: input.name,
          level: input.level,
          description: input.description || null,
          version: { increment: 1 },
        },
      });
      await this.setPermissions(tx, id, added, removed);
      await this.log(tx, ActivityAction.ROLE_CHANGED, actorId, role.code, { agregados: added, quitados: removed });
    });
  }

  /** Desactivado, no se asigna a nadie más; quien lo tiene lo conserva. */
  setActive(actorId: string, id: string, version: number, active: boolean): Promise<void> {
    return this.change(actorId, async (tx) => {
      const role = await this.editable(tx, id, version);
      if (role.active === active) return;
      await tx.role.update({ where: { id }, data: { active, version: { increment: 1 } } });
      const action = active ? ActivityAction.ROLE_REACTIVATED : ActivityAction.ROLE_DEACTIVATED;
      await this.log(tx, action, actorId, role.code);
    });
  }

  private change<T>(actorId: string, work: (tx: PrismaTx) => Promise<T>): Promise<T> {
    return asAdministrator(this.prisma, this.clock, actorId, work);
  }

  private async editable(tx: PrismaTx, id: string, version: number) {
    const role = UUID.test(id)
      ? await tx.role.findUnique({
          where: { id },
          include: { permissions: { select: { permission: { select: { code: true } } } } },
        })
      : null;
    if (!role) throw Problems.notFound();
    if (role.code === ADMIN || role.code === CLIENT) throw protectedRole();
    if (role.version !== version) throw changed();
    return role;
  }

  private async freeName(tx: PrismaTx, name: string, id: string | null): Promise<void> {
    // Igual que el disparador `rol_nombre_unico`. El `insensitive` de Prisma usa ILIKE: ahí "_" y "%" son comodines.
    const same = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM identidad.rol WHERE lower(nombre) = lower(${name})`;
    if (same.some((role) => role.id !== id)) throw nameTaken();
  }

  private async setPermissions(tx: PrismaTx, roleId: string, add: string[], remove: string[]): Promise<void> {
    if (remove.length > 0) {
      await tx.rolePermission.deleteMany({ where: { roleId, permission: { code: { in: remove } } } });
    }
    if (add.length === 0) return;
    const permissions = await tx.permission.findMany({
      where: { code: { in: add }, reserved: false },
      select: { id: true },
    });
    await tx.rolePermission.createMany({ data: permissions.map((p) => ({ roleId, permissionId: p.id })) });
  }

  private log(
    tx: PrismaTx,
    action: (typeof ActivityAction)[keyof typeof ActivityAction],
    actorId: string,
    code: string,
    detail?: { agregados: string[]; quitados: string[] },
  ): Promise<void> {
    return this.activity.record({ action, actorId, reason: code, ...(detail ? { detail } : {}) }, tx);
  }
}
