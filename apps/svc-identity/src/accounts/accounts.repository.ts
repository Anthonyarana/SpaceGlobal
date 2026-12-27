// T044: acceso a los datos de las cuentas (FR-002, FR-025).
// - Nombre, correo y teléfono se cifran antes de llegar a la base y se descifran solo para su dueño.
// - El correo se busca y se exige único por su huella (correo_indice): la restricción única de PostgreSQL decide
//   incluso ante registros simultáneos (principio IV). Una violación se traduce en EmailAlreadyRegisteredError.
import { Inject, Injectable } from '@nestjs/common';
import type { Me } from '@spaceglobal/contracts';
import { LegalDocumentsService } from '../consents/legal-documents.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { PASSWORD_ALGORITHM } from '../infrastructure/crypto/password-hasher.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { LocationColumns } from './location.js';

export const CLIENT_ROLE = 'CLIENTE';

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super('Ya existe una cuenta con ese correo');
    this.name = 'EmailAlreadyRegisteredError';
  }
}

export interface NewAccount {
  fullName: string;
  email: string;
  phone: string | null;
  locale: string | undefined;
  timeZone: string | undefined;
  passwordHash: string;
  location: LocationColumns;
}

/** Violación de la restricción única del correo (también cuando llega dentro de una transacción). */
export function isUniqueEmailViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false;
  const meta = JSON.stringify(error.meta ?? {});
  return meta.includes('correo_indice') || meta.includes('emailIndex') || meta === '{}';
}
import { accountTypeOf, currentRoles, permissionsOf } from '../sessions/session.service.js';

@Injectable()
export class AccountsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: PersonalDataCipher,
    private readonly fingerprinter: Fingerprinter,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly legal: LegalDocumentsService,
  ) {}

  /**
   * Inserta usuario, credencial y rol CLIENTE (FR-008) dentro de la transacción recibida.
   * Nadie puede elegir otro rol: el rol no llega desde la petición.
   */
  async insert(tx: PrismaTx, account: NewAccount, at: Date): Promise<string> {
    const role = await tx.role.findUniqueOrThrow({ where: { code: CLIENT_ROLE }, select: { id: true } });
    const user = await tx.user.create({
      data: {
        nameEncrypted: toBytes(this.cipher.encrypt(account.fullName, 'usuario.nombre')),
        emailEncrypted: toBytes(this.cipher.encrypt(account.email, 'usuario.correo')),
        emailIndex: toBytes(this.fingerprinter.email(account.email)),
        phoneEncrypted: account.phone === null ? null : toBytes(this.cipher.encrypt(account.phone, 'usuario.telefono')),
        ...(account.locale ? { preferredLanguage: account.locale } : {}),
        ...(account.timeZone ? { timeZone: account.timeZone } : {}),
        ...account.location,
        createdAt: at,
        updatedAt: at,
        credential: {
          create: { passwordHash: account.passwordHash, algorithm: PASSWORD_ALGORITHM, updatedAt: at },
        },
      },
      select: { id: true },
    });
    await tx.userRole.create({
      data: { userId: user.id, roleId: role.id, validFrom: at, assignedBy: user.id },
    });
    return user.id;
  }

  /** Datos propios descifrados (FR-018). Solo se llama con el usuario de la sesión (FR-023). */
  async findMe(userId: string): Promise<Me | null> {
    const now = this.clock.now();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: currentRoles(now),
      },
    });
    if (!user) return null;
    const accountType = accountTypeOf(user.userType);
    return {
      id: user.id,
      fullName: this.cipher.decrypt(user.nameEncrypted, 'usuario.nombre'),
      email: this.cipher.decrypt(user.emailEncrypted, 'usuario.correo'),
      emailConfirmed: user.emailConfirmedAt !== null,
      phone: user.phoneEncrypted ? this.cipher.decrypt(user.phoneEncrypted, 'usuario.telefono') : null,
      locale: user.preferredLanguage,
      timeZone: user.timeZone,
      roles: [...new Set(user.roles.map((r) => r.role.code))].sort(),
      version: user.version,
      location: user.countryCode
        ? { country: user.countryCode, division: user.divisionCode, city: user.cityCode }
        : null,
      countryRequired: accountType === 'CUSTOMER' && !user.countryCode,
      pendingLegal: accountType === 'CUSTOMER' ? await this.legal.pendingFor(user.id) : [],
      accountType,
      permissions: permissionsOf(accountType, user.roles),
    };
  }
}
