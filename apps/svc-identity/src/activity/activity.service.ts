// T027: registro de actividad de la cuenta (FR-027; research.md §9).
// Guarda quién, qué, cuándo, por qué (código) y qué campos cambiaron; nunca contraseñas ni valores personales.
// La tabla solo admite INSERT y SELECT para el servicio (T019), así los registros no se alteran después.
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { IdentityAction } from '@spaceglobal/contracts';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { currentCorrelationId } from '../infrastructure/http/request-context.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const ActivityAction = {
  ACCOUNT_CREATED: 'CUENTA_CREADA',
  LOGIN_SUCCEEDED: 'ACCESO_CORRECTO',
  LOGIN_FAILED: 'ACCESO_FALLIDO',
  ACCOUNT_LOCKED: 'CUENTA_BLOQUEADA',
  LOGOUT: 'SESION_CERRADA',
  SESSIONS_REVOKED: 'SESIONES_REVOCADAS',
  PROFILE_UPDATED: 'DATOS_CORREGIDOS',
  EMAIL_CHANGED: 'CORREO_CAMBIADO',
  PASSWORD_CHANGED: 'CONTRASENA_CAMBIADA',
  CONSENT_RECORDED: 'CONSENTIMIENTO_REGISTRADO',
  ORIGIN_LIMITED: 'ORIGEN_LIMITADO',
  LOCATION_UPDATED: 'UBICACION_ACTUALIZADA',
  PERSONAL_DATA_READ: 'DATOS_PERSONALES_CONSULTADOS',
  STAFF_CREATED: 'CUENTA_INTERNA_CREADA',
  ACTIVATION_LINK_CREATED: 'ENLACE_DE_ACTIVACION_GENERADO',
  ACCOUNT_ACTIVATED: 'CUENTA_ACTIVADA',
  ROLE_ASSIGNED: 'ROL_ASIGNADO',
  ROLE_REMOVED: 'ROL_RETIRADO',
  ACCOUNT_DEACTIVATED: 'CUENTA_DESACTIVADA',
  ACCOUNT_REACTIVATED: 'CUENTA_REACTIVADA',
  ROLE_CREATED: 'ROL_CREADO',
  ROLE_CHANGED: 'ROL_CAMBIADO',
  ROLE_DEACTIVATED: 'ROL_DESACTIVADO',
  ROLE_REACTIVATED: 'ROL_REACTIVADO',
  LEGAL_TEXT_PUBLISHED: 'TEXTO_LEGAL_PUBLICADO',
  CUSTOMER_SEARCHED: 'CLIENTE_BUSCADO',
  CUSTOMER_BLOCKED: 'CLIENTE_BLOQUEADO',
  CUSTOMER_UNBLOCKED: 'CLIENTE_DESBLOQUEADO',
  HISTORY_VIEWED: 'HISTORIAL_CONSULTADO',
  // `satisfies`: una acción que no esté en la lista de los contratos (y por tanto sin texto) no compila.
} as const satisfies Record<string, IdentityAction>;
export type ActivityAction = (typeof ActivityAction)[keyof typeof ActivityAction];

/** Campos que se pueden nombrar en `campos`. Son nombres de columna, nunca valores. */
export const TRACKED_FIELDS = [
  'nombre',
  'correo',
  'telefono',
  'idioma_preferido',
  'zona_horaria',
  'contrasena',
  'estado',
  'pais_codigo',
  'division_codigo',
  'ciudad_codigo',
] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];

const CODE = /^[A-Z][A-Z0-9_]*$/;

export interface ActivityEntry {
  action: ActivityAction;
  /** Cuenta afectada; nulo si el correo no existe. */
  userId?: string | null;
  /** Quién hizo la acción; nulo si no se conoce. */
  actorId?: string | null;
  /** Código del motivo, p. ej. CONTRASENA_INCORRECTA. Nunca texto libre. */
  reason?: string | null;
  fields?: readonly TrackedField[];
  /** Solo en consultas de datos personales: cuántas personas y, entre servicios, quién preguntó. Sin datos personales. */
  detail?:
    | { servicio?: 'svc-organizations' | 'svc-catalog' | 'svc-reservations'; cantidad: number }
    /** Cambios de roles (FR-037): códigos de permisos, sin datos personales. */
    | { agregados: string[]; quitados: string[] };
}

@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Agrega una entrada. Con `tx`, queda dentro de la misma transacción del cambio que registra. */
  async record(entry: ActivityEntry, tx?: PrismaTx): Promise<void> {
    if (entry.reason != null && (!CODE.test(entry.reason) || entry.reason.length > 80)) {
      throw new Error('El motivo del registro de actividad debe ser un código en mayúsculas');
    }
    const fields = [...new Set(entry.fields ?? [])];
    if (fields.some((f) => !TRACKED_FIELDS.includes(f))) {
      throw new Error('Campo no permitido en el registro de actividad');
    }
    const client = tx ?? this.prisma;
    await client.activityLog.create({
      data: {
        action: entry.action,
        userId: entry.userId ?? null,
        actorId: entry.actorId ?? null,
        reason: entry.reason ?? null,
        fields,
        ...(entry.detail ? { detail: entry.detail } : {}),
        correlationId: currentCorrelationId() ?? randomUUID(),
        occurredAt: this.clock.now(),
      },
    });
  }
}
