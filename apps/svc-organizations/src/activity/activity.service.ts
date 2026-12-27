// R2 T135: registro de actividad de svc-organizations (FR-032, RN-014; data-model.md: registro_actividad).
// Solo se guardan códigos e identificadores, nunca datos personales legibles (principio IX, regla 5): el servicio
// rechaza antes de escribir un tipo desconocido, un motivo que no sea un código o un detalle con un campo sensible,
// un texto libre o un objeto anidado. La base lo vuelve a exigir con sus CHECK (T134).
import { Injectable } from '@nestjs/common';
import { createMasker, currentCorrelationId } from '@spaceglobal/service-kit';
import { ORGANIZATIONS_SENSITIVE_KEYS } from '../config/logging.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

/** Tipos de data-model.md ("Tipos de actividad"); el CHECK de la migración tiene la misma lista. */
export const ACTIVITY_TYPES = [
  'EMPRESA_REGISTRADA',
  'EMPRESA_CORREGIDA',
  'RUC_CORREGIDO',
  'ESTABLECIMIENTO_REGISTRADO',
  'ESTABLECIMIENTO_CORREGIDO',
  'ESTABLECIMIENTO_DESACTIVADO',
  'ESTABLECIMIENTO_REACTIVADO',
  'INVITACION_CREADA',
  'INVITACION_CANCELADA',
  'INVITACION_ACEPTADA',
  'INVITACION_RECHAZADA',
  'ACCESO_RETIRADO',
  'PAPEL_CAMBIADO',
  'MIEMBRO_SALIO',
  'VERIFICACION_CAMBIADA',
  'LIMITE_ALCANZADO',
  'DOCUMENTO_CARGADO',
  'DOCUMENTOS_ENVIADOS',
  'DOCUMENTO_CONSULTADO',
  'DOCUMENTO_REVISADO',
  'REVISION_TERMINADA',
  'DECISION_TOMADA',
  'NEGOCIO_CONSULTADO',
  'NEGOCIOS_CONSULTADOS',
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** Valores admitidos en el detalle: códigos, identificadores, números y verdadero o falso. */
export type ActivityDetailValue = string | number | boolean | null;

export interface ActivityEntry {
  type: ActivityType;
  actorUserId?: string | null;
  companyId?: string | null;
  objectId?: string | null;
  reason?: string | null;
  detail?: Record<string, ActivityDetailValue>;
}

const CODE = /^[A-Z][A-Z0-9_]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const masker = createMasker(ORGANIZATIONS_SENSITIVE_KEYS);

function checkDetail(detail: Record<string, unknown>): Record<string, ActivityDetailValue> {
  for (const [key, value] of Object.entries(detail)) {
    if (masker.isSensitiveKey(key)) throw new Error(`El detalle de la actividad no admite el campo sensible "${key}"`);
    if (value === null || typeof value === 'boolean' || typeof value === 'number') continue;
    if (typeof value === 'string' && (CODE.test(value) || UUID.test(value))) continue;
    const kind = typeof value === 'object' ? 'objeto anidado' : 'texto libre';
    throw new Error(`El detalle de la actividad solo admite códigos, identificadores, números y verdadero o falso ("${key}": ${kind})`);
  }
  return detail as Record<string, ActivityDetailValue>;
}

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Registra una actividad. Con `tx`, dentro de la misma transacción del cambio que registra. */
  async record(entry: ActivityEntry, tx?: PrismaTx): Promise<void> {
    if (!(ACTIVITY_TYPES as readonly string[]).includes(entry.type)) {
      throw new Error(`Tipo de actividad desconocido: ${entry.type}`);
    }
    if (entry.reason != null && !CODE.test(entry.reason)) {
      throw new Error('El motivo de la actividad debe ser un código en mayúsculas');
    }
    const detail = checkDetail(entry.detail ?? {});
    const client = tx ?? this.prisma;
    await client.activityLog.create({
      data: {
        type: entry.type,
        actorUserId: entry.actorUserId ?? null,
        companyId: entry.companyId ?? null,
        objectId: entry.objectId ?? null,
        reason: entry.reason ?? null,
        correlationId: currentCorrelationId() ?? null,
        detail,
      },
    });
  }
}
