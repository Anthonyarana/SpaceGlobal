// R2 T173 y T175: registrar, ver y corregir negocios (historia 2). Orden al registrar: formato (400, no cuenta),
// límite (429) y RUC repetido (409, sí cuenta). Empresa, administradora, expediente, verificación y actividad se
// guardan en una sola transacción.
import { Injectable } from '@nestjs/common';
import {
  type Company,
  type CompanyInput,
  type CompanyLocation,
  CompanyProblemCode,
  type CompanyRole,
  type CompanySummary,
  type CompanyUpdate,
  LocationProblemCode,
  normalizeTaxId,
  requiredDocuments,
  taxIdProblem,
  type TaxpayerType,
  type VerificationStatus,
} from '@spaceglobal/contracts';
import { geo } from '@spaceglobal/geo';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { ActivityService } from '../activity/activity.service.js';
import { VerificationResetService } from '../documents/verification-reset.service.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { AttemptLimitService } from './attempt-limit.service.js';
import { CompanyCrypto } from './company-crypto.js';

const TYPE_TO_DB: Record<TaxpayerType, string> = {
  NATURAL_PERSON: 'PERSONA_NATURAL',
  FOREIGNER_WITHOUT_ID_CARD: 'EXTRANJERO_SIN_CEDULA',
  PRIVATE_COMPANY: 'SOCIEDAD_PRIVADA',
  PUBLIC_ENTITY: 'ENTIDAD_PUBLICA',
};
export const TYPE_FROM_DB = Object.fromEntries(Object.entries(TYPE_TO_DB).map(([api, db]) => [db, api])) as Record<
  string,
  TaxpayerType
>;
export const STATUS_FROM_DB: Record<string, VerificationStatus> = {
  PENDIENTE: 'PENDING',
  EN_REVISION: 'IN_REVIEW',
  CON_OBSERVACIONES: 'OBSERVED',
  POR_DECIDIR: 'AWAITING_DECISION',
  SUSPENDIDA: 'SUSPENDED',
  VERIFICADA: 'VERIFIED',
  RECHAZADA: 'REJECTED',
};
export const roleFromDb = (role: string): CompanyRole => (role === 'ADMINISTRADORA' ? 'ADMINISTRATOR' : 'MEMBER');

const taxIdTaken = () =>
  new ProblemException({
    status: 409,
    code: CompanyProblemCode.TAX_ID_ALREADY_REGISTERED,
    title: 'Ese RUC ya está registrado',
  });
const versionConflict = () =>
  new ProblemException({ status: 409, code: CompanyProblemCode.VERSION_CONFLICT, title: 'Los datos cambiaron' });

const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === 'P2002';

export function assertLocation(location: CompanyLocation): void {
  const code = geo.checkLocation(location, { requireDivisionAndCity: true });
  if (!code) return;
  const field = code.startsWith('COUNTRY') ? 'country' : code.startsWith('DIVISION') ? 'division' : 'city';
  throw new ProblemException({
    status: 400,
    code: LocationProblemCode.LOCATION_INVALID,
    title: 'Ubicación no válida',
    errors: [{ field: `location.${field}`, code }],
  });
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly limits: AttemptLimitService,
    private readonly activity: ActivityService,
    private readonly verificationReset: VerificationResetService,
  ) {}

  async list(userId: string): Promise<CompanySummary[]> {
    const memberships = await this.prisma.member.findMany({
      where: { userId, until: null },
      include: { company: true },
      orderBy: { since: 'asc' },
    });
    const files = await this.prisma.verificationFile.findMany({
      where: { companyId: { in: memberships.map((m) => m.companyId) } },
    });
    const status = new Map(files.map((f) => [f.companyId, f.status]));
    return memberships.map((m) => ({
      id: m.companyId,
      legalName: this.crypto.decrypt(m.company.legalNameEncrypted, 'empresa.razon_social'),
      myRole: roleFromDb(m.role),
      verificationStatus: STATUS_FROM_DB[status.get(m.companyId) ?? 'PENDIENTE'] ?? 'PENDING',
      // R4 (FR-020): quien administra o está autorizado, si el negocio no está suspendido.
      canBook: (m.role === 'ADMINISTRADORA' || m.canBook) && status.get(m.companyId) !== 'SUSPENDIDA',
    }));
  }

  async get(companyId: string, role: CompanyRole): Promise<Company> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw Problems.notFound();
    const file = await this.prisma.verificationFile.findUnique({ where: { companyId } });
    return {
      id: company.id,
      legalName: this.crypto.decrypt(company.legalNameEncrypted, 'empresa.razon_social'),
      myRole: role,
      verificationStatus: STATUS_FROM_DB[file?.status ?? 'PENDIENTE'] ?? 'PENDING',
      taxpayerType: TYPE_FROM_DB[company.taxpayerType] as TaxpayerType,
      taxId: this.crypto.decrypt(company.taxIdEncrypted, 'empresa.identificacion'),
      location: { country: company.countryCode, division: company.divisionCode, city: company.cityCode },
      address: this.crypto.decrypt(company.addressEncrypted, 'empresa.direccion'),
      version: company.version,
    };
  }

  async register(userId: string, input: CompanyInput): Promise<Company> {
    assertLocation(input.location);
    await this.limits.consume(userId, 'REGISTRO_EMPRESA');
    const taxId = normalizeTaxId(input.taxId);
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.create({
          data: {
            legalNameEncrypted: this.crypto.encrypt(input.legalName, 'empresa.razon_social'),
            countryCode: input.location.country,
            taxpayerType: TYPE_TO_DB[input.taxpayerType],
            taxIdEncrypted: this.crypto.encrypt(taxId, 'empresa.identificacion'),
            taxIdIndex: this.crypto.taxIdIndex(input.location.country, taxId),
            divisionCode: input.location.division,
            cityCode: input.location.city,
            addressEncrypted: this.crypto.encrypt(input.address, 'empresa.direccion'),
            createdBy: userId,
          },
          select: { id: true },
        });
        await tx.member.create({ data: { companyId: company.id, userId, role: 'ADMINISTRADORA' } });
        const file = await tx.verificationFile.create({ data: { companyId: company.id }, select: { id: true } });
        await tx.verification.create({
          data: {
            fileId: file.id,
            status: 'PENDIENTE',
            responsibleType: 'SISTEMA',
            reason: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS',
          },
        });
        await this.activity.record(
          { type: 'EMPRESA_REGISTRADA', actorUserId: userId, companyId: company.id, objectId: company.id },
          tx,
        );
        return company.id;
      });
    } catch (error) {
      // La única restricción única que puede saltar en una empresa nueva es la del RUC por país.
      if (isUniqueViolation(error)) throw taxIdTaken();
      throw error;
    }
    return this.get(id, 'ADMINISTRATOR');
  }

  async update(userId: string, companyId: string, input: CompanyUpdate): Promise<Company> {
    const current = await this.get(companyId, 'ADMINISTRATOR');
    if (current.version !== input.version) throw versionConflict();

    const location = input.location ?? current.location;
    const taxpayerType = input.taxpayerType ?? current.taxpayerType;
    const taxId = normalizeTaxId(input.taxId ?? current.taxId);
    const legalName = input.legalName ?? current.legalName;
    const address = input.address ?? current.address;

    if (input.location) assertLocation(location);
    const problem = taxIdProblem(taxpayerType, taxId);
    if (problem) throw Problems.validation([{ field: 'taxId', code: problem }]);
    // El país forma parte de la huella: cambiarlo es, para la unicidad, cambiar de RUC.
    const taxIdChanged = taxId !== current.taxId || location.country !== current.location.country;
    if (taxIdChanged) await this.limits.consume(userId, 'CORRECCION_RUC');
    const typeChanged = taxpayerType !== current.taxpayerType;

    // Archivos de borradores que dejan de pedirse; se borran cuando la base confirme.
    let obsolete: string[];
    try {
      obsolete = await this.prisma.$transaction(async (tx) => {
        let removed: string[] = [];
        const { count } = await tx.company.updateMany({
          where: { id: companyId, version: input.version },
          data: {
            legalNameEncrypted: this.crypto.encrypt(legalName, 'empresa.razon_social'),
            countryCode: location.country,
            taxpayerType: TYPE_TO_DB[taxpayerType],
            taxIdEncrypted: this.crypto.encrypt(taxId, 'empresa.identificacion'),
            taxIdIndex: this.crypto.taxIdIndex(location.country, taxId),
            divisionCode: location.division,
            cityCode: location.city,
            addressEncrypted: this.crypto.encrypt(address, 'empresa.direccion'),
            version: { increment: 1 },
          },
        });
        if (count !== 1) throw versionConflict();
        if (taxIdChanged || typeChanged) {
          removed = await this.verificationReset.apply(tx, {
            userId,
            companyId,
            reason: taxIdChanged ? 'RUC_CORREGIDO' : 'TIPO_CORREGIDO',
            required: requiredDocuments(location.country, taxpayerType),
          });
        }
        await this.activity.record(
          {
            type: taxIdChanged ? 'RUC_CORREGIDO' : 'EMPRESA_CORREGIDA',
            actorUserId: userId,
            companyId,
            objectId: companyId,
          },
          tx,
        );
        return removed;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw taxIdTaken();
      throw error;
    }
    await this.verificationReset.discard(obsolete);
    return this.get(companyId, 'ADMINISTRATOR');
  }
}
