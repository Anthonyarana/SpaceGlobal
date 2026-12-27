// R2B fase 6 (spec 003, US6; FR-029 a FR-032): buscar por correo exacto, bloquear y desbloquear cuentas de clientes y
// propietarios. Una cuenta interna no existe para estas operaciones: se desactiva en "Cuentas internas". Nada se borra
// y nada de lo que hay en svc-organizations cambia.
import { Inject, Injectable } from '@nestjs/common';
import { type BlockReason, type Customer, type CustomerSearchResult, MeProblemCode } from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SELECT = { id: true, nameEncrypted: true, status: true, createdAt: true, version: true } as const;

const changed = () =>
  new ProblemException({ status: 409, code: MeProblemCode.VERSION_CONFLICT, title: 'La cuenta cambió desde que la abriste' });

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly cipher: PersonalDataCipher,
    private readonly fingerprinter: Fingerprinter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Cada búsqueda queda registrada, sin el correo escrito. Si no se puede registrar, no se entrega. */
  async search(actorId: string, email: string): Promise<CustomerSearchResult> {
    const user = await this.prisma.user.findFirst({
      where: { emailIndex: toBytes(this.fingerprinter.email(email)), userType: 'EXTERNO' },
      select: SELECT,
    });
    await this.activity.record({
      action: ActivityAction.CUSTOMER_SEARCHED,
      actorId,
      userId: user?.id ?? null,
      detail: { cantidad: user ? 1 : 0 },
    });
    return { account: user ? this.view(user) : null };
  }

  block(actorId: string, id: string, reason: BlockReason, version: number): Promise<Customer> {
    return this.change(id, version, 'ACTIVO', 'SUSPENDIDO', async (tx) => {
      await this.activity.record({ action: ActivityAction.CUSTOMER_BLOCKED, userId: id, actorId, reason, fields: ['estado'] }, tx);
      // Los dos servicios preguntan por la sesión en cada petición: deja de servir desde la siguiente (FR-030).
      const { count } = await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: this.clock.now() },
      });
      if (count > 0) {
        await this.activity.record({ action: ActivityAction.SESSIONS_REVOKED, userId: id, actorId, reason: 'CUENTA_BLOQUEADA' }, tx);
      }
    });
  }

  unblock(actorId: string, id: string, version: number): Promise<Customer> {
    return this.change(id, version, 'SUSPENDIDO', 'ACTIVO', (tx) =>
      this.activity.record({ action: ActivityAction.CUSTOMER_UNBLOCKED, userId: id, actorId, fields: ['estado'] }, tx),
    );
  }

  /** Solo vale si la cuenta sigue como se vio: de dos cambios a la vez, el segundo no hace nada. */
  private change(
    id: string,
    version: number,
    from: 'ACTIVO' | 'SUSPENDIDO',
    to: 'ACTIVO' | 'SUSPENDIDO',
    then: (tx: PrismaTx) => Promise<void>,
  ): Promise<Customer> {
    if (!UUID.test(id)) throw Problems.notFound();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id, userType: 'EXTERNO', version, status: from },
        data: { status: to, version: { increment: 1 }, updatedAt: this.clock.now() },
      });
      if (count === 0) {
        const exists = await tx.user.count({ where: { id, userType: 'EXTERNO' } });
        throw exists ? changed() : Problems.notFound();
      }
      await then(tx);
      return this.view(await tx.user.findUniqueOrThrow({ where: { id }, select: SELECT }));
    });
  }

  private view(user: { id: string; nameEncrypted: Uint8Array; status: string; createdAt: Date; version: number }): Customer {
    return {
      id: user.id,
      fullName: this.cipher.decrypt(user.nameEncrypted, 'usuario.nombre'),
      status: user.status === 'ACTIVO' ? 'ACTIVE' : 'BLOCKED',
      createdAt: user.createdAt.toISOString(),
      version: user.version,
    };
  }
}
