// R4 fase 5 (FR-024, plan §3): pedir permiso a reservas antes de un cambio que puede estorbar a lo reservado. Solo entre
// servicios: catálogo (recursos) y organizaciones (establecimientos y, desde la fase 9, el negocio entero al suspenderlo).
import { z } from 'zod';
import { QUANTITY_MAX } from '../catalog/resource.js';

/** Mientras dura, no se guardan horarios nuevos en lo que se está cambiando. */
export const CHANGE_VETO_SECONDS = 60;
/** Quien pidió permiso guarda antes de este tiempo o abandona: nunca después de que venza la veda. */
export const CHANGE_SAVE_MS = 15_000;
/** Lo que reservas puede tardar en dar el permiso: pasar miles de reservas a otras unidades lleva unos segundos. */
export const CHANGE_PREPARE_MS = 6_000;

const resource = z.strictObject({ resourceId: z.uuid() });
const establishment = z.strictObject({ establishmentId: z.uuid() });
const company = z.strictObject({ companyId: z.uuid() });
const units = z.array(z.uuid()).max(QUANTITY_MAX);
const amount = z.int().min(0).max(1_000_000);
/** La que dio `changes/version` antes de leer los datos: si otro cambio pasó en medio, se vuelve a empezar. */
const seenVersion = z.int().min(0);

export const changeRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('UNITS_REMOVED'),
    scope: resource,
    /** Las que dejan de ofrecerse y las que quedan. */
    unitIds: units.min(1),
    remainingUnitIds: units,
    seenVersion,
  }),
  z.strictObject({
    kind: z.literal('QUANTITY'),
    scope: resource,
    value: z.int().min(1).max(QUANTITY_MAX),
    seenVersion,
  }),
  z.strictObject({ kind: z.literal('CAPACITY'), scope: resource, value: amount }),
  z.strictObject({ kind: z.literal('MOVE'), scope: resource }),
  z.strictObject({ kind: z.literal('ARCHIVE'), scope: resource }),
  z.strictObject({ kind: z.literal('DEACTIVATE'), scope: establishment }),
  z.strictObject({ kind: z.literal('TIME_ZONE'), scope: establishment }),
  /** Nunca se rechaza: solo veda guardar y confirmar en ese negocio mientras organizaciones lo suspende. */
  z.strictObject({ kind: z.literal('SUSPEND'), scope: company }),
]);
export type ChangeRequest = z.infer<typeof changeRequestSchema>;

export const changeVersionQuerySchema = z.strictObject({ scope: resource });
export type ChangeVersionQuery = z.infer<typeof changeVersionQuerySchema>;
export const changeVersionSchema = z.strictObject({ version: seenVersion });

export const changeAnswerSchema = z.strictObject({ changeId: z.uuid() });
export const changeFinishSchema = z.strictObject({ changeId: z.uuid(), applied: z.boolean() });
export type ChangeFinish = z.infer<typeof changeFinishSchema>;
