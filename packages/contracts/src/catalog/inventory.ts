// R3 fase 5: movimientos de inventario (FR-005, FR-006, FR-042). Contrato: specs/004-catalog/contracts/catalog-api.yaml.
// La web usa las mismas reglas que el servidor.
import { z } from 'zod';
import { QUANTITY_MAX } from './resource.js';
import { publicText } from './text.js';

export const MOVEMENT_TYPES = ['ENTRY', 'EXIT', 'ADJUSTMENT', 'TRANSFER', 'WRITE_OFF'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export const MOVEMENT_REASONS = [
  'PURCHASE',
  'RETURN',
  'DAMAGE',
  'LOSS',
  'OBSOLETE',
  'RELOCATION',
  'COUNT_CORRECTION',
  'OTHER',
] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];
export const MOVEMENT_DIRECTIONS = ['ADD', 'REMOVE'] as const;
export type MovementDirection = (typeof MOVEMENT_DIRECTIONS)[number];

/** Qué motivos tienen sentido con cada tipo. La base de datos exige lo mismo. */
export const REASONS_BY_TYPE: Record<MovementType, readonly MovementReason[]> = {
  ENTRY: ['PURCHASE', 'RETURN', 'OTHER'],
  EXIT: ['RETURN', 'OTHER'],
  WRITE_OFF: ['DAMAGE', 'LOSS', 'OBSOLETE', 'OTHER'],
  ADJUSTMENT: ['COUNT_CORRECTION', 'OTHER'],
  TRANSFER: ['RELOCATION', 'OTHER'],
};

/** Si el movimiento crea unidades. Los demás usan las que ya hay. */
export const addsUnits = (type: MovementType, direction?: MovementDirection | null) =>
  type === 'ENTRY' || (type === 'ADJUSTMENT' && direction === 'ADD');

export const NOTE_MAX = 300;
export const HISTORY_PAGE_SIZE = 20;
/** Cuántos códigos de un movimiento lleva el historial; `quantity` dice cuántos fueron. */
export const HISTORY_CODES_MAX = 20;

export const movementNoteSchema = publicText({ min: 2, max: NOTE_MAX, multiline: true });

export const movementInputSchema = z
  .strictObject({
    /** Lo crea el navegador: repetir el envío, si se perdió la respuesta, no mueve dos veces. */
    id: z.uuid(),
    type: z.enum(MOVEMENT_TYPES),
    reason: z.enum(MOVEMENT_REASONS),
    quantity: z.int().min(1).max(QUANTITY_MAX).optional(),
    unitIds: z
      .array(z.uuid())
      .min(1)
      .max(QUANTITY_MAX)
      .refine((v) => new Set(v).size === v.length, { error: 'duplicated' })
      .optional(),
    direction: z.enum(MOVEMENT_DIRECTIONS).optional(),
    toEstablishmentId: z.uuid().optional(),
    note: movementNoteSchema.optional(),
  })
  .superRefine((v, ctx) => {
    const wrong = (path: string) => ctx.addIssue({ code: 'custom', path: [path], message: 'NOT_ALLOWED' });
    if (!REASONS_BY_TYPE[v.type].includes(v.reason)) wrong('reason');
    if ((v.direction !== undefined) !== (v.type === 'ADJUSTMENT')) wrong('direction');
    if ((v.toEstablishmentId !== undefined) !== (v.type === 'TRANSFER')) wrong('toEstablishmentId');
    if (addsUnits(v.type, v.direction)) {
      if (v.unitIds !== undefined) wrong('unitIds');
      if (v.quantity === undefined) wrong('quantity');
    } else if ((v.quantity === undefined) === (v.unitIds === undefined)) {
      wrong('quantity');
    }
  });
export type MovementInput = z.infer<typeof movementInputSchema>;

/** Cuántas hay, cuántas están en el establecimiento del recurso (las que se ofrecen) y cuántas en otro. */
export const stockSchema = z.object({ total: z.int().min(0), offered: z.int().min(0), elsewhere: z.int().min(0) });
export type Stock = z.infer<typeof stockSchema>;

export const movementResultSchema = z.object({ offerPaused: z.boolean(), stock: stockSchema });
export type MovementResult = z.infer<typeof movementResultSchema>;

export const movementSchema = z.object({
  id: z.uuid(),
  type: z.enum(MOVEMENT_TYPES),
  direction: z.enum(MOVEMENT_DIRECTIONS).nullable(),
  reason: z.enum(MOVEMENT_REASONS),
  quantity: z.int().min(1),
  createdAt: z.iso.datetime({ offset: true }),
  /** El nombre de quien lo hizo, pedido a identidad; `null` si no respondió. */
  by: z.string().nullable(),
  note: z.string().nullable(),
  /** Dónde estaban las unidades y a dónde fueron (solo traslados), por nombre. */
  from: z.array(z.string()),
  to: z.string().nullable(),
  codes: z.array(z.string()),
});
export type Movement = z.infer<typeof movementSchema>;
export const movementListSchema = z.object({
  items: z.array(movementSchema),
  total: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1),
});
export type MovementList = z.infer<typeof movementListSchema>;
export const movementPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });
