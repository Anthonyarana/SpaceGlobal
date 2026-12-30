// R3 T429 (FR-005, FR-040, FR-042): las existencias de un equipo o mobiliario. Quien administra registra movimientos
// (antes de guardar ve qué va a cambiar) y ve el historial. Si algo falla o vence la sesión, lo escrito sigue ahí.
import {
  addsUnits,
  type Blocking,
  CatalogProblemCode,
  type Establishment,
  MOVEMENT_DIRECTIONS,
  MOVEMENT_TYPES,
  type MovementDirection,
  type MovementInput,
  movementInputSchema,
  movementNoteSchema,
  type MovementType,
  NOTE_MAX,
  QUANTITY_MAX,
  REASONS_BY_TYPE,
  type Resource,
  type Stock,
  ReservationProblemCode,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RequiredMark } from '@/components/forms/required-mark';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { BookedList, blockingOf } from './booked-list';
import { MovementHistory } from './movement-history';
import { whole } from './resource-fields';
import { useInventoryActions, useUnits } from './resources-api';

const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';
const CONTROL =
  'w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base aria-invalid:border-destructive focus-visible:outline-2 focus-visible:outline-offset-2';

export interface Picked {
  id: string;
  code: string;
  placeId: string;
}

interface Values {
  type: MovementType | '';
  direction: MovementDirection | '';
  byUnits: boolean;
  quantity: string;
  picked: Picked[];
  to: string;
  reason: string;
  note: string;
}

const EMPTY: Values = {
  type: '',
  direction: '',
  byUnits: false,
  quantity: '',
  picked: [],
  to: '',
  reason: '',
  note: '',
};

type Field = 'type' | 'direction' | 'quantity' | 'units' | 'to' | 'reason' | 'note';
type Errors = Partial<Record<Field, string>>;
type Problem =
  | 'session'
  | 'forbidden'
  | 'notFound'
  | 'inactive'
  | 'mismatch'
  | 'notEnough'
  | 'unavailable'
  | 'limit'
  | 'same'
  | 'unsure'
  | 'booked'
  | 'unchecked'
  | 'other';

function problemOf(failure: ApiError): Problem {
  if (failure.status === 401) return 'session';
  if (failure.status === 403) return 'forbidden';
  if (failure.status === 404) return 'notFound';
  if (failure.code === CatalogProblemCode.MOVEMENT_MISMATCH) return 'mismatch';
  if (failure.code === CatalogProblemCode.NOT_ENOUGH_STOCK) return 'notEnough';
  if (failure.code === CatalogProblemCode.UNIT_NOT_AVAILABLE) return 'unavailable';
  if (failure.code === CatalogProblemCode.UNIT_LIMIT) return 'limit';
  if (failure.code === CatalogProblemCode.SAME_ESTABLISHMENT) return 'same';
  if (failure.code === CatalogProblemCode.ESTABLISHMENT_INACTIVE) return 'inactive';
  if (failure.code === ReservationProblemCode.BOOKED) return 'booked';
  if (failure.code === ReservationProblemCode.CHANGE_UNCHECKED) return 'unchecked';
  // Sin respuesta, o un fallo a medias: pudo quedar registrado.
  const unavailable = failure.code === 'SERVICE_UNAVAILABLE';
  return failure.status === 0 || (failure.status >= 500 && !unavailable) ? 'unsure' : 'other';
}

function Select({
  id,
  label,
  value,
  options,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label htmlFor={id} className="text-[15px] font-semibold">
          {label}
        </label>
        <RequiredMark />
      </div>
      <select
        id={id}
        required
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`h-12 ${CONTROL}`}
      >
        <option value="">{t('choose')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <FieldError id={id} error={error} />
    </div>
  );
}

const FieldError = ({ id, error }: { id: string; error: string | undefined }) =>
  error ? (
    <p id={`${id}-error`} className="text-sm font-medium text-destructive">
      {error}
    </p>
  ) : null;

/** Dos opciones que se excluyen. Toda la fila se puede tocar. */
function Choice({
  id,
  legend,
  options,
  value,
  error,
  onChange,
}: {
  id: string;
  legend: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="grid min-w-0 gap-1" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-1 text-[15px] font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-x-6">
        {options.map((option, i) => (
          <label key={option.value} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              id={i === 0 ? id : undefined}
              name={id}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="size-5"
            />
            {option.label}
          </label>
        ))}
      </div>
      <FieldError id={id} error={error} />
    </fieldset>
  );
}

/** Las unidades por páginas, para marcar cuáles. Lo marcado se conserva al cambiar de página. */
export function UnitPicker({
  id = 'movement-units',
  companyId,
  resourceId,
  picked,
  error,
  onChange,
}: {
  /** Para que cada formulario tenga el suyo. */
  id?: string;
  companyId: string;
  resourceId: string;
  picked: Picked[];
  error: string | undefined;
  onChange: (picked: Picked[]) => void;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.inventory' });
  const { t: tr } = useTranslation('companies', { keyPrefix: 'resources' });
  const [page, setPage] = useState(1);
  const query = useUnits(companyId, resourceId, page);
  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // Alguien pudo retirar las de la página que se veía.
  if (data && !query.isPlaceholderData && page > pages) setPage(pages);
  const chosen = new Set(picked.map((p) => p.id));
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      className="grid min-w-0 gap-2 outline-none"
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="mb-1 text-[15px] font-semibold">{t('picked', { count: picked.length })}</legend>
      {data ? (
        <ul className="grid max-h-72 min-w-0 overflow-y-auto rounded-lg border px-3">
          {data.items.map((unit) => (
            <li key={unit.id} className="border-b last:border-b-0">
              <label className="flex min-h-11 min-w-0 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={chosen.has(unit.id)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? [...picked, { id: unit.id, code: unit.code, placeId: unit.establishmentId }]
                        : picked.filter((p) => p.id !== unit.id),
                    )
                  }
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {unit.code}
                  {unit.establishmentName ? ` · ${unit.establishmentName}` : ''}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : query.isError ? (
        <Button type="button" variant="outline" className="justify-self-start" onClick={() => void query.refetch()}>
          {tr('retry')}
        </Button>
      ) : (
        <LoadingBlock label={tr('units.loading')}>
          <SkeletonRows rows={3} />
        </LoadingBlock>
      )}
      {pages > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {t('previousUnits')}
          </Button>
          <p className="text-sm">{tr('units.page', { page, pages })}</p>
          <Button type="button" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            {t('nextUnits')}
          </Button>
        </div>
      ) : null}
      <FieldError id={id} error={error} />
    </fieldset>
  );
}

interface Plan {
  count: number;
  after: Stock;
}

/** Cómo quedarían las existencias. El servidor vuelve a comprobarlo todo. */
function planOf(values: Values, stock: Stock, home: string | undefined, destination: string | undefined): Plan {
  const count = values.byUnits ? values.picked.length : whole(values.quantity);
  const here = values.byUnits ? values.picked.filter((p) => p.placeId === home).length : count;
  let { total, offered } = stock;
  if (values.type && addsUnits(values.type, values.direction || null)) {
    total += count;
    offered += count;
  } else if (values.type === 'TRANSFER') {
    offered -= here;
    // Solo eligiendo cuáles se puede traer de vuelta.
    if (destination === home) offered += count;
  } else {
    total -= count;
    offered -= here;
  }
  return { count, after: { total, offered, elsewhere: total - offered } };
}

function MovementForm({
  companyId,
  resource,
  stock,
  places,
}: {
  companyId: string;
  resource: Resource;
  stock: Stock;
  places: Establishment[];
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.inventory' });
  const actions = useInventoryActions(companyId, resource.id);
  const [values, setValues] = useState<Values>(EMPTY);
  /** El id del movimiento: reintentar no mueve dos veces. Cambia cuando ya se registró. */
  const [id, setId] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<Errors>({});
  const [reviewing, setReviewing] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [booked, setBooked] = useState<Blocking | null>(null);
  /** Lo enviado cuando no se supo si se guardó. Reintentar manda exactamente eso, y el servidor no lo repite. */
  const [unsure, setUnsure] = useState<MovementInput | null>(null);
  const [saved, setSaved] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(0);
  const messageRef = useRef<HTMLDivElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (notice > 0) messageRef.current?.focus();
  }, [notice]);
  useEffect(() => {
    if (reviewing) reviewRef.current?.focus();
  }, [reviewing]);
  useEffect(() => {
    const first = (Object.keys(errors) as Field[])[0];
    if (first) document.getElementById(`movement-${first}`)?.focus();
  }, [errors]);

  const { type, direction } = values;
  const adds = type !== '' && addsUnits(type, direction || null);
  const byUnits = !adds && values.byUnits;
  const home = resource.establishment;
  const destinations = places.filter((p) => p.active && (byUnits || p.id !== home?.id));
  const destination = destinations.find((p) => p.id === values.to);
  const current: Values = { ...values, byUnits };
  const plan = planOf(current, stock, home?.id, type === 'TRANSFER' ? destination?.id : undefined);

  /** Cualquier cambio obliga a revisar de nuevo. */
  const change = (next: Partial<Values>) => {
    setValues((v) => ({ ...v, ...next }));
    setReviewing(false);
    setUnsure(null);
    setSaved(false);
    setErrors({});
  };

  const check = (): Errors => {
    const found: Errors = {};
    if (!type) return { type: t('errors.type') };
    if (type === 'ADJUSTMENT' && !direction) found.direction = t('errors.direction');
    if (byUnits) {
      if (values.picked.length === 0) found.units = t('errors.units');
      else if (type === 'TRANSFER' && values.picked.some((p) => p.placeId === destination?.id))
        found.units = t('errors.same');
    } else {
      const count = whole(values.quantity);
      if (!(count >= 1 && count <= QUANTITY_MAX)) found.quantity = t('errors.quantity');
      else if (adds && stock.total + count > QUANTITY_MAX) {
        found.quantity = t('errors.limit', { free: QUANTITY_MAX - stock.total });
      } else if (!adds && count > stock.offered && (type !== 'ADJUSTMENT' || direction)) {
        found.quantity = t('errors.notEnough', { name: home?.name ?? '', offered: stock.offered });
      }
    }
    if (type === 'TRANSFER' && !destination) found.to = t('errors.to');
    if (!REASONS_BY_TYPE[type].some((r) => r === values.reason)) found.reason = t('errors.reason');
    if (values.note.trim() && !movementNoteSchema.safeParse(values.note).success) found.note = t('errors.note');
    return found;
  };

  const input = (): MovementInput | null => {
    const parsed = movementInputSchema.safeParse({
      id,
      type,
      reason: values.reason,
      ...(byUnits ? { unitIds: values.picked.map((p) => p.id) } : { quantity: whole(values.quantity) }),
      ...(type === 'ADJUSTMENT' ? { direction } : {}),
      ...(type === 'TRANSFER' ? { toEstablishmentId: values.to } : {}),
      ...(values.note.trim() ? { note: values.note } : {}),
    });
    return parsed.success ? parsed.data : null;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    setSaved(false);
    // Si pudo quedar registrado, las existencias ya cambiaron: comprobarlas otra vez lo rechazaría sin razón.
    const found = unsure ? {} : check();
    const body = unsure ?? input();
    if (Object.keys(found).length > 0 || !body) {
      setReviewing(false);
      setErrors(found);
      return;
    }
    setErrors({});
    // Intro, o el primer botón, solo muestran qué va a cambiar.
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    setBusy(true);
    try {
      const result = await actions.register(body);
      setPaused(result.offerPaused);
      setUnsure(null);
      setValues(EMPTY);
      setId(crypto.randomUUID());
      setReviewing(false);
      setSaved(true);
    } catch (error) {
      const key = problemOf(error as ApiError);
      // Sin sesión tampoco se sabe si el envío anterior quedó.
      // Sin poder preguntar a reservas no se guardó nada nuevo: lo que estaba en duda sigue igual.
      if (key !== 'session' && key !== 'other' && key !== 'unchecked') setUnsure(key === 'unsure' ? body : null);
      // Ese id ya quedó con otros datos: lo que se envíe después, tras verlo, es otro movimiento.
      if (key === 'mismatch') setId(crypto.randomUUID());
      if (key === 'mismatch' || key === 'notEnough' || key === 'unavailable' || key === 'booked') setReviewing(false);
      setBooked(blockingOf(error));
      if (key === 'unavailable') setValues((v) => ({ ...v, picked: [] }));
      setProblem(key);
    } finally {
      setBusy(false);
      setNotice((n) => n + 1);
    }
  };

  const what = type === 'ADJUSTMENT' ? direction : type;
  const rows = ['total', 'offered', 'elsewhere'] as const;
  return (
    <form noValidate aria-labelledby="movement-title" onSubmit={(e) => void submit(e)} className={CARD}>
      <h2 id="movement-title" className="text-lg font-semibold">
        {t('formTitle')}
      </h2>
      <div ref={messageRef} tabIndex={-1} className="grid gap-2 outline-none empty:hidden">
        {saved ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t('saved')}
            {paused ? <span className="block">{t('offerPaused')}</span> : null}
          </p>
        ) : null}
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`problems.${problem}`)}
            {problem === 'booked' && booked ? <BookedList blocking={booked} /> : null}
          </div>
        ) : null}
      </div>
      <Select
        id="movement-type"
        label={t('type')}
        value={type}
        options={MOVEMENT_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))}
        error={errors.type}
        // Los motivos y el destino dependen del movimiento.
        onChange={(v) => change({ type: v as MovementType | '', direction: '', reason: '', to: '' })}
      />
      {type === 'ADJUSTMENT' ? (
        <Choice
          id="movement-direction"
          legend={t('direction')}
          options={MOVEMENT_DIRECTIONS.map((v) => ({ value: v, label: t(`directions.${v}`) }))}
          value={direction}
          error={errors.direction}
          onChange={(v) => change({ direction: v as MovementDirection })}
        />
      ) : null}
      {type !== '' && !adds ? (
        <Choice
          id="movement-which"
          legend={t('which')}
          options={[
            { value: 'quantity', label: t('byQuantity') },
            { value: 'units', label: t('byUnits') },
          ]}
          value={byUnits ? 'units' : 'quantity'}
          onChange={(v) => change({ byUnits: v === 'units' })}
        />
      ) : null}
      {byUnits ? (
        <UnitPicker
          companyId={companyId}
          resourceId={resource.id}
          picked={values.picked}
          error={errors.units}
          onChange={(picked) => change({ picked })}
        />
      ) : (
        <TextField
          id="movement-quantity"
          label={t('quantity')}
          required
          inputMode="numeric"
          autoComplete="off"
          {...(type !== '' && !adds ? { hint: t('byQuantityHint', { name: home?.name ?? '' }) } : {})}
          value={values.quantity}
          onChange={(e) => change({ quantity: e.target.value })}
          error={errors.quantity}
        />
      )}
      {type === 'TRANSFER' ? (
        <Select
          id="movement-to"
          label={t('to')}
          value={destination ? values.to : ''}
          options={destinations.map((p) => ({ value: p.id, label: p.name }))}
          error={errors.to}
          onChange={(to) => change({ to })}
        />
      ) : null}
      <Select
        id="movement-reason"
        label={t('reason')}
        value={values.reason}
        options={type ? REASONS_BY_TYPE[type].map((v) => ({ value: v, label: t(`reasons.${v}`) })) : []}
        error={errors.reason}
        onChange={(reason) => change({ reason })}
      />
      <div className="grid gap-1.5">
        <label htmlFor="movement-note" className="text-[15px] font-semibold">
          {t('note')}
        </label>
        <p id="movement-note-hint" className="text-sm text-muted-foreground">
          {t('noteHint')}
        </p>
        <textarea
          id="movement-note"
          rows={2}
          maxLength={NOTE_MAX * 2}
          value={values.note}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={errors.note ? 'movement-note-hint movement-note-error' : 'movement-note-hint'}
          onChange={(e) => change({ note: e.target.value })}
          className={`py-2 ${CONTROL}`}
        />
        <FieldError id="movement-note" error={errors.note} />
      </div>
      {reviewing && what ? (
        <div
          ref={reviewRef}
          tabIndex={-1}
          role="group"
          aria-label={t('reviewTitle')}
          className="grid gap-2 rounded-lg bg-soft p-4 outline-none"
        >
          <p className="font-semibold">
            {t(`what.${what}`, { count: plan.count })} {t(`because.${values.reason}`)}
            {destination && type === 'TRANSFER' ? ` · ${t('history.toOnly', { to: destination.name })}` : ''}
          </p>
          {byUnits ? (
            <p className="text-sm [overflow-wrap:anywhere]">{values.picked.map((p) => p.code).join(', ')}</p>
          ) : null}
          {unsure ? null : (
            <ul className="text-sm">
              {rows.map((row) => (
                <li key={row}>{t(`change_${row}`, { from: stock[row], to: plan.after[row] })}</li>
              ))}
            </ul>
          )}
          <p className="text-sm">{t('forever')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {t('confirm')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setReviewing(false);
                reviewButton.current?.focus();
              }}
            >
              {t('back')}
            </Button>
          </div>
        </div>
      ) : null}
      {/* Se oculta, sin quitarlo, para que el foco pueda volver a él. */}
      <Button
        type="submit"
        ref={reviewButton}
        variant="outline"
        className={reviewing ? 'sr-only' : 'justify-self-start'}
        tabIndex={reviewing ? -1 : undefined}
        aria-hidden={reviewing ? true : undefined}
      >
        {t('review')}
      </Button>
    </form>
  );
}

export function InventorySection({
  companyId,
  resource,
  admin,
  canEdit,
  places,
}: {
  companyId: string;
  resource: Resource;
  /** Quien administra ve el historial; para cambiarlo, además, el negocio tiene que estar verificado. */
  admin: boolean;
  canEdit: boolean;
  places: Establishment[];
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.inventory' });
  const stock = resource.stock;
  if (!stock) return null;
  return (
    <>
      <section aria-labelledby="stock-title" className={CARD}>
        <h2 id="stock-title" className="text-lg font-semibold">
          {t('title')}
        </h2>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {(['total', 'offered', 'elsewhere'] as const).map((key) => (
            <div key={key} className="grid content-between gap-1 rounded-lg border p-2">
              <dt className="text-sm text-muted-foreground">{t(key)}</dt>
              <dd className="text-2xl font-bold">{stock[key]}</dd>
            </div>
          ))}
        </dl>
        {stock.elsewhere > 0 ? (
          <p className="rounded-md bg-soft p-3 text-sm font-medium">
            {t('elsewhereWarning', { count: stock.elsewhere })}
          </p>
        ) : null}
        {stock.offered === 0 ? <p className="text-sm font-medium">{t('noneOffered')}</p> : null}
      </section>
      {canEdit ? <MovementForm companyId={companyId} resource={resource} stock={stock} places={places} /> : null}
      {admin ? <MovementHistory companyId={companyId} resourceId={resource.id} canEdit={canEdit} /> : null}
    </>
  );
}
