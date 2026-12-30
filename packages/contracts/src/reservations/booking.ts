// R4 fase 4A: guardar un horario 15 minutos (specs/005-reservations/contracts/reservations-api.yaml).
import { z } from 'zod';
import { cancellationSchema, MINIMUM_HOURS_MAX } from '../catalog/offer.js';
import { priceLineSchema } from '../catalog/price.js';
import { SIMULATIONS } from '../finance/charges.js';
import { minutesBetween } from './local.js';
import { localDateTimeSchema } from './schedule.js';

export const HOLD_MINUTES = 15;
export const COMMISSION_PERCENT = 10;
/** Cuántas veces puede guardar una persona en una hora (FR-010). */
export const HOLDS_PER_HOUR = 10;
/** FR-013: con estos pagos rechazados, lo guardado ya no admite más intentos. */
export const MAX_REJECTED_PAYMENTS = 10;
export const BOOKINGS_PAGE = 20;
export const BOOKING_STATUSES = ['HELD', 'EXPIRED', 'CONFIRMED', 'COMPLETED', 'ANNULLED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

const amount = z.string().regex(/^\d{1,16}\.\d{2}$/);

export const bookingInputSchema = z
  .strictObject({
    /** Lo crea el navegador; repetirlo no crea otra reserva. */
    id: z.uuid(),
    offerId: z.uuid(),
    from: localDateTimeSchema,
    to: localDateTimeSchema,
    /** Personas en un espacio; unidades en lo demás. */
    quantity: z.int().min(1).max(100_000),
    /** El total que la persona vio. */
    expectedTotal: amount,
    /** A nombre de qué negocio; sin él, a nombre propio (FR-020). */
    onBehalfOfCompanyId: z.uuid().optional(),
  })
  .refine(
    ({ from, to }) => {
      const minutes = minutesBetween(from, to);
      return minutes > 0 && minutes <= MINIMUM_HOURS_MAX * 60;
    },
    { path: ['to'], message: 'PERIOD' },
  );
export type BookingInput = z.infer<typeof bookingInputSchema>;

export const bookingSchema = z.strictObject({
  id: z.uuid(),
  offerId: z.uuid(),
  status: z.enum(BOOKING_STATUSES),
  /** Solo mientras está guardada: hasta cuándo, y cuánto falta según el reloj de la base. */
  expiresAt: z.iso.datetime().optional(),
  expiresInSeconds: z.int().min(0).optional(),
  /** Solo mientras está guardada: el tiempo libre del negocio al guardar, en minutos. */
  gapMinutes: z.int().min(0).optional(),
  /** Hay un pago del que todavía no se sabe cómo quedó: no vence ni se suelta hasta saberlo. */
  paymentPending: z.literal(true).optional(),
  /** Anulada, o guardada que se soltó, porque el negocio que ofrece no está disponible (FR-025). */
  annulReason: z.literal('BUSINESS_UNAVAILABLE').optional(),
  title: z.string(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  timeZone: z.string(),
  quantity: z.int().min(1),
  total: amount,
  currency: z.literal('USD'),
  breakdown: z.array(priceLineSchema),
  cancellation: cancellationSchema,
  conditions: z.string().optional(),
  /** Si se reservó a nombre de un negocio: cuál, su nombre público y quién la hizo. */
  onBehalfOfCompanyId: z.uuid().optional(),
  onBehalfOf: z.string().optional(),
  bookedBy: z.string().optional(),
  /** La hizo otra persona del negocio: se ve, pero no se paga. */
  byOther: z.literal(true).optional(),
});
export type Booking = z.infer<typeof bookingSchema>;

/** «Mis reservas»: próximas (guardadas sin vencer o confirmadas sin terminar) o pasadas (todo lo demás). */
export const BOOKING_LISTS = ['upcoming', 'past'] as const;
export type BookingListName = (typeof BOOKING_LISTS)[number];
export const bookingListQuerySchema = z.strictObject({
  when: z.enum(BOOKING_LISTS).default('upcoming'),
  /** Solo las hechas a nombre de ese negocio. */
  companyId: z.uuid().optional(),
  cursor: z.string().max(200).optional(),
});
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;
export const bookingListSchema = z.strictObject({
  items: z.array(bookingSchema),
  nextCursor: z.string().optional(),
  /** R4 fase 7: no se pudo saber de qué negocios es, así que faltan las hechas a nombre de uno. */
  businessUnavailable: z.literal(true).optional(),
});
export type BookingList = z.infer<typeof bookingListSchema>;

/** Los pasos del historial: los estados y que un cambio del negocio la pasó a otra unidad. */
export const HISTORY_STEPS = [...BOOKING_STATUSES, 'REASSIGNED'] as const;
export type HistoryStep = (typeof HISTORY_STEPS)[number];

/** Quién dio cada paso (FR-030): quien reservó, el negocio que ofrece o el sistema solo. */
export const HISTORY_BY = ['PERSON', 'BUSINESS', 'SYSTEM'] as const;
export type HistoryBy = (typeof HISTORY_BY)[number];

export const bookingDetailSchema = bookingSchema.extend({
  history: z.array(z.strictObject({ status: z.enum(HISTORY_STEPS), at: z.iso.datetime(), by: z.enum(HISTORY_BY) })),
  /** La dirección exacta: solo confirmada o completada (FR-017). No se guarda en reservas. */
  address: z.string().optional(),
  /** Le toca verla pero ahora no se pudo consultar. */
  addressUnavailable: z.literal(true).optional(),
  /** Guardada que ya no admite más pagos: llegó al límite de rechazados. */
  paymentsExhausted: z.literal(true).optional(),
  /** Si hay devolución (simulada): siempre es de todo lo pagado. */
  refund: z.strictObject({ amount }).optional(),
});
export type BookingDetail = z.infer<typeof bookingDetailSchema>;

/** El horario guardado de la persona, si tiene uno. */
export const currentBookingSchema = z.strictObject({ booking: bookingSchema.nullable() });
export type CurrentBooking = z.infer<typeof currentBookingSchema>;

/** R4 6A: un intento de pago. El monto no viaja: lo pone reservas con lo que guardó. */
export const paymentInputSchema = z.strictObject({
  /** Uno por intento; lo crea el navegador y repetirlo devuelve lo mismo. */
  attemptId: z.uuid(),
  /** «Leí las reglas del lugar y las acepto». */
  acceptedRules: z.literal(true),
  /** El pago es simulado: la persona elige qué pasa. No hay tarjeta ni ningún dato de pago. */
  simulate: z.enum(SIMULATIONS),
});
export type PaymentInput = z.infer<typeof paymentInputSchema>;

/**
 * R4 fase 8 (FR-031, FR-032): lo que ven quienes administran el negocio que ofrece. Solo reservas que llegaron a
 * confirmarse: un horario guardado sin pagar no le muestra a nadie más quién lo guardó.
 */
export const receivedBookingSchema = bookingSchema
  .pick({
    id: true,
    offerId: true,
    status: true,
    title: true,
    from: true,
    to: true,
    timeZone: true,
    quantity: true,
    total: true,
    currency: true,
    /** El nombre público del negocio por el que se reservó, y el nombre de quien la hizo. */
    onBehalfOf: true,
    bookedBy: true,
  })
  .extend({
    /** De quien reservó. Falta, como el nombre, si identidad no respondió; no se guarda en reservas. */
    email: z.string().optional(),
    /** Se reservó a nombre de un negocio, aunque ahora no se sepa su nombre. */
    forBusiness: z.literal(true).optional(),
    /** Todavía no la abrió nadie que administre. */
    isNew: z.boolean(),
  });
export type ReceivedBooking = z.infer<typeof receivedBookingSchema>;

export const receivedListQuerySchema = z.strictObject({ cursor: z.string().max(200).optional() });
export type ReceivedListQuery = z.infer<typeof receivedListQuerySchema>;
export const receivedListSchema = z.strictObject({
  items: z.array(receivedBookingSchema),
  nextCursor: z.string().optional(),
});
export type ReceivedList = z.infer<typeof receivedListSchema>;

export const receivedSummarySchema = z.strictObject({ new: z.int().min(0) });
export type ReceivedSummary = z.infer<typeof receivedSummarySchema>;

export const receivedDetailSchema = receivedBookingSchema.extend({
  cancellation: cancellationSchema,
  history: bookingDetailSchema.shape.history,
});
export type ReceivedDetail = z.infer<typeof receivedDetailSchema>;

/** R4 (FR-025): cuántas reservas se anularán al suspender. Solo el número. */
export const annulmentPreviewSchema = z.strictObject({ count: z.int().min(0) });
export type AnnulmentPreview = z.infer<typeof annulmentPreviewSchema>;
