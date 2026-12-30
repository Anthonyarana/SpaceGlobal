// R2 T188: establecimientos de un negocio (FR-025 a FR-027). Los pueden gestionar la administradora y el miembro
// (FR-023). No se borran: se desactivan y se reactivan con sus datos (RN-013). Cada cambio queda registrado en la
// misma transacción (FR-032).
import { Inject, Injectable } from '@nestjs/common';
import {
  type ChangeRequest,
  CompanyProblemCode,
  type Establishment,
  type EstablishmentInput,
  type EstablishmentUpdate,
} from '@spaceglobal/contracts';
import { geo } from '@spaceglobal/geo';
import { ChangePermission, LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { ActivityService, type ActivityType } from '../activity/activity.service.js';
import { assertLocation } from '../companies/companies.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const versionConflict = () =>
  new ProblemException({ status: 409, code: CompanyProblemCode.VERSION_CONFLICT, title: 'Los datos cambiaron' });

function assertTimeZone(country: string, timeZone: string): void {
  if (!geo.timeZones(country).includes(timeZone)) {
    throw Problems.validation([{ field: 'timeZone', code: 'TIME_ZONE_INVALID' }]);
  }
}

interface Row {
  id: string;
  name: string;
  countryCode: string;
  divisionCode: string;
  cityCode: string;
  addressEncrypted: Uint8Array;
  timeZone: string;
  active: boolean;
  version: number;
}

@Injectable()
export class EstablishmentsService {
  private readonly permission: ChangePermission;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly activity: ActivityService,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.permission = new ChangePermission(config.reservations, logger);
  }

  async list(companyId: string): Promise<Establishment[]> {
    const rows = await this.prisma.establishment.findMany({
      where: { companyId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => this.present(row));
  }

  async create(userId: string, companyId: string, input: EstablishmentInput): Promise<Establishment> {
    assertLocation(input.location);
    assertTimeZone(input.location.country, input.timeZone);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.establishment.create({
        data: {
          companyId,
          name: input.name,
          countryCode: input.location.country,
          divisionCode: input.location.division,
          cityCode: input.location.city,
          addressEncrypted: this.crypto.encrypt(input.address, 'establecimiento.direccion'),
          timeZone: input.timeZone,
          updatedBy: userId,
        },
      });
      await this.activity.record(
        { type: 'ESTABLECIMIENTO_REGISTRADO', actorUserId: userId, companyId, objectId: created.id },
        tx,
      );
      return created;
    });
    return this.present(row);
  }

  async update(userId: string, companyId: string, id: string, input: EstablishmentUpdate): Promise<Establishment> {
    // Se busca dentro del negocio de la ruta: el de otro negocio no existe para quien pregunta.
    const current = UUID.test(id) ? await this.prisma.establishment.findFirst({ where: { id, companyId } }) : null;
    if (!current) throw Problems.notFound();
    if (current.version !== input.version) throw versionConflict();
    const before = this.present(current);

    // La ubicación solo se revisa si cambia: una ciudad que dejó de estar vigente se conserva.
    const location = input.location ?? before.location;
    const moved =
      location.country !== before.location.country ||
      location.division !== before.location.division ||
      location.city !== before.location.city;
    if (moved) assertLocation(location);
    const timeZone = input.timeZone ?? before.timeZone;
    if (timeZone !== before.timeZone || location.country !== before.location.country) {
      assertTimeZone(location.country, timeZone);
    }
    const name = input.name ?? before.name;
    const address = input.address ?? before.address;
    const active = input.active ?? before.active;

    const actions: ActivityType[] = [];
    if (moved || timeZone !== before.timeZone || name !== before.name || address !== before.address) {
      actions.push('ESTABLECIMIENTO_CORREGIDO');
    }
    if (active !== before.active) actions.push(active ? 'ESTABLECIMIENTO_REACTIVADO' : 'ESTABLECIMIENTO_DESACTIVADO');
    if (actions.length === 0) return before;

    // R4 (FR-024): desactivarlo o cambiarle la zona estorba a lo reservado en él, así que se pide permiso antes.
    // Corregir su nombre o su dirección sigue libre.
    const scope = { establishmentId: id };
    const change = (): ChangeRequest | null => {
      if (before.active && !active) return { scope, kind: 'DEACTIVATE' };
      return timeZone === before.timeZone ? null : { scope, kind: 'TIME_ZONE' };
    };
    await this.permission.during(change, (inTime) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.establishment.updateMany({
          where: { id, companyId, version: input.version },
          data: {
            name,
            countryCode: location.country,
            divisionCode: location.division,
            cityCode: location.city,
            addressEncrypted: this.crypto.encrypt(address, 'establecimiento.direccion'),
            timeZone,
            active,
            updatedBy: userId,
            version: { increment: 1 },
          },
        });
        if (count !== 1) throw versionConflict();
        for (const type of actions) {
          await this.activity.record({ type, actorUserId: userId, companyId, objectId: id }, tx);
        }
        inTime();
      }),
    );
    return { id, name, location, address, timeZone, active, version: input.version + 1 };
  }

  private present(row: Row): Establishment {
    return {
      id: row.id,
      name: row.name,
      location: { country: row.countryCode, division: row.divisionCode, city: row.cityCode },
      address: this.crypto.decrypt(row.addressEncrypted, 'establecimiento.direccion'),
      timeZone: row.timeZone,
      active: row.active,
      version: row.version,
    };
  }
}
