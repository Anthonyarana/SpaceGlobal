// R3 T445 (FR-020 a FR-025, FR-033, FR-040): la oferta de un recurso y publicar o pausar. Se guarda y se publica sobre
// la versión que se abrió. Si otra persona la cambió, se muestra lo actual y lo escrito sigue ahí.
import {
  type Cancellation,
  CANCELLATIONS,
  CatalogProblemCode,
  CONDITIONS_MAX,
  DISCOUNT_MAX,
  DISCOUNT_MIN,
  minutesOf,
  MINIMUM_HOURS_MAX,
  type Offer,
  offerInputSchema,
  OfferProblemCode,
  type PublishRequirement,
  type Resource,
  timeOf,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { RequiredMark } from '@/components/forms/required-mark';
import { TextField } from '@/components/forms/text-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/features/account/api';
import { money } from '@/features/public/money';
import { useOfferActions } from './resources-api';

const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';
const CONTROL =
  'w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-destructive';

const HOURS = Array.from({ length: MINIMUM_HOURS_MAX }, (_, i) => String(i + 1));
const TIMES = Array.from({ length: 48 }, (_, i) => timeOf(i * 30));
const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
/** La hora en que termina una franja; si pasa de la medianoche, la del día siguiente. */
const untilOf = (start: string, durationMinutes: number) => timeOf((minutesOf(start) + durationMinutes) % 1440);

interface Values {
  title: string;
  price: string;
  minimumHours: string;
  cancellation: Cancellation | '';
  conditions: string;
  discount: boolean;
  percent: string;
  /** Los días marcados, juntos y en orden: "135". */
  days: string;
  from: string;
  to: string;
}
type Field = keyof Values;

const toValues = (offer: Offer | undefined): Values => ({
  title: offer?.title ?? '',
  price: offer ? offer.price.amount.replace('.', ',') : '',
  minimumHours: String(offer?.minimumHours ?? 1),
  cancellation: offer?.cancellation ?? '',
  conditions: offer?.conditions ?? '',
  discount: !!offer?.discount,
  percent: offer?.discount ? String(offer.discount.percent) : '',
  days: offer?.discount?.days.join('') ?? '',
  from: offer?.discount?.start ?? '14:00',
  to: offer?.discount ? untilOf(offer.discount.start, offer.discount.durationMinutes) : '16:00',
});

const differences = (a: Values, b: Values) => (Object.keys(a) as Field[]).filter((key) => a[key] !== b[key]);

/** "12", "12,5" o "12.50" → "12.50"; otra cosa no es un precio. */
export function amountOf(text: string): string {
  const found = /^\s*(\d{1,8})(?:[.,](\d{1,2}))?\s*$/.exec(text);
  return found ? `${Number(found[1])}.${(found[2] ?? '').padEnd(2, '0')}` : '';
}

function parse(values: Values, version: number) {
  const parsed = offerInputSchema.safeParse({
    title: values.title,
    ...(values.conditions.trim() ? { conditions: values.conditions } : {}),
    price: { amount: amountOf(values.price), currency: 'USD' },
    minimumHours: Number(values.minimumHours),
    cancellation: values.cancellation,
    // Sin descuento no se envía: el servidor lo quita.
    ...(values.discount
      ? {
          discount: {
            percent: /^\s*\d+\s*$/.test(values.percent) ? Number(values.percent) : 0,
            days: [...values.days].map(Number),
            start: values.from,
            // La misma hora de inicio y fin son 24 horas.
            durationMinutes: (minutesOf(values.to) - minutesOf(values.from) + 1440) % 1440 || 1440,
          },
        }
      : {}),
    version,
  });
  const fieldOf = (path: PropertyKey[]) => (path[0] === 'discount' ? path[1] : path[0]) as Field;
  const errors = parsed.success ? [] : [...new Set(parsed.error.issues.map((issue) => fieldOf(issue.path)))];
  return { input: parsed.data, errors };
}

type Problem = 'session' | 'forbidden' | 'notFound' | 'conflict' | 'minimum' | 'unavailable' | 'other';

function problemOf(failure: ApiError): Problem {
  if (failure.status === 401) return 'session';
  if (failure.status === 403) return 'forbidden';
  if (failure.status === 404) return 'notFound';
  if (failure.code === CatalogProblemCode.VERSION_CONFLICT) return 'conflict';
  if (failure.code === OfferProblemCode.MINIMUM_DOES_NOT_FIT) return 'minimum';
  return failure.status === 0 || failure.status >= 500 ? 'unavailable' : 'other';
}

const TONES = { DRAFT: 'neutral', PUBLISHED: 'ok', PAUSED: 'wait' } as const;

export function OfferStatusBadge({ status }: { status: Offer['status'] }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.offer' });
  return <Badge tone={TONES[status]}>{t(`status.${status}`)}</Badge>;
}

/** La oferta tal como está guardada, para quien solo mira y para comparar tras un choque. */
function Saved({ offer }: { offer: Offer }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.offer' });
  const rows: Array<[string, string]> = [
    [t('title'), offer.title],
    [t('price'), t('perHour', { price: money(offer.price) })],
    [t('minimum'), t('hours', { count: offer.minimumHours })],
    [t('cancellation'), t(`cancellations.${offer.cancellation}`)],
    ...(offer.conditions ? [[t('conditions'), offer.conditions] as [string, string]] : []),
    [
      t('discount.legend'),
      offer.discount
        ? t('discount.summary', {
            percent: offer.discount.percent,
            from: offer.discount.start,
            to: untilOf(offer.discount.start, offer.discount.durationMinutes),
            days: offer.discount.days.map((d) => t(`days.${String(d) as '1'}`)).join(', '),
          })
        : t('discount.none'),
    ],
  ];
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-1 border-b py-3 last:border-b-0 sm:grid-cols-3 sm:gap-4">
          <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
          <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere] sm:col-span-2">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Editor({ companyId, resource }: { companyId: string; resource: Resource }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.offer' });
  const actions = useOfferActions(companyId, resource.id);
  const offer = resource.offer;
  const version = offer?.version ?? 0;

  const [form, setForm] = useState(() => ({ values: toValues(offer), opened: toValues(offer), version }));
  const [errors, setErrors] = useState<Field[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [missing, setMissing] = useState<PublishRequirement[]>([]);
  const [done, setDone] = useState<'saved' | 'published' | 'paused' | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(0);
  const messageRef = useRef<HTMLDivElement>(null);

  // Cambió en otra ventana: lo que no se tocó pasa a lo actual. Si tocan lo mismo, al guardar habrá un aviso.
  if (form.version !== version) {
    const current = toValues(offer);
    const written = differences(form.values, form.opened);
    const theirs = differences(current, form.opened);
    if (problem === 'conflict' || !written.some((key) => theirs.includes(key))) {
      const values = { ...current };
      for (const key of written) Object.assign(values, { [key]: form.values[key] });
      setForm({ values, opened: current, version });
    }
  }

  useEffect(() => {
    if (notice > 0) messageRef.current?.focus();
  }, [notice]);
  useEffect(() => {
    if (errors[0]) document.getElementById(`offer-${errors[0]}`)?.focus();
  }, [errors]);

  const clear = () => {
    setErrors([]);
    setProblem(null);
    setMissing([]);
    setDone(null);
  };
  const change = (values: Partial<Values>) => setForm((f) => ({ ...f, values: { ...f.values, ...values } }));
  const fail = (failure: ApiError) => {
    if (failure.code === OfferProblemCode.NOT_PUBLISHABLE) {
      setMissing((failure.problem?.errors ?? []).map((e) => e.field as PublishRequirement));
    } else setProblem(problemOf(failure));
    setNotice((n) => n + 1);
  };

  /** Guarda lo escrito si cambió. Devuelve la oferta como quedó, o `null` si hay algo que corregir. */
  const save = async () => {
    const { input, errors: found } = parse(form.values, form.version);
    if (!input) {
      setErrors(found);
      return null;
    }
    if (offer && differences(form.values, form.opened).length === 0 && form.version === offer.version) return offer;
    const saved = await actions.save(input);
    const values = toValues(saved);
    setForm({ values, opened: values, version: saved.version });
    return saved;
  };

  const run = async (work: () => Promise<void>) => {
    clear();
    setBusy(true);
    try {
      await work();
    } catch (error) {
      fail(error as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const succeed = (key: 'saved' | 'published' | 'paused') => {
    setDone(key);
    setNotice((n) => n + 1);
  };

  const published = offer?.status === 'PUBLISHED';
  const error = (field: Field) => (errors.includes(field) ? t(`errors.${field}`) : undefined);

  return (
    <form
      noValidate
      aria-labelledby="offer-heading"
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (await save()) succeed('saved');
        });
      }}
    >
      <div ref={messageRef} tabIndex={-1} className="grid gap-2 outline-none empty:hidden">
        {done ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t(`done.${done}`)}
          </p>
        ) : null}
        {problem ? (
          <p role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`problems.${problem}`)}
          </p>
        ) : null}
        {missing.length > 0 ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            <p className="font-medium">{t('missingTitle')}</p>
            <ul className="mt-1 list-disc pl-5">
              {missing.map((key) => (
                <li key={key}>
                  {t(`missing.${key}`)}
                  {key === 'PUBLIC_NAME' ? (
                    <>
                      {' '}
                      <Link to={`/negocios/${companyId}`} className="font-semibold underline underline-offset-4">
                        {t('goToName')}
                      </Link>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {problem === 'conflict' && offer ? (
        <section aria-labelledby="offer-current" className="rounded-lg border px-4 py-2">
          <h3 id="offer-current" className="pt-2 font-semibold">
            {t('current')}
          </h3>
          <Saved offer={offer} />
        </section>
      ) : null}
      <p className="rounded-md bg-soft p-3 text-sm">{t('warning')}</p>
      <TextField
        id="offer-title"
        label={t('title')}
        required
        autoComplete="off"
        hint={t('titleHint')}
        value={form.values.title}
        onChange={(e) => change({ title: e.target.value })}
        error={error('title')}
      />
      <TextField
        id="offer-price"
        label={t('price')}
        required
        inputMode="decimal"
        autoComplete="off"
        hint={t('priceHint')}
        value={form.values.price}
        onChange={(e) => change({ price: e.target.value })}
        error={error('price')}
      />
      <div className="grid gap-1.5">
        <label htmlFor="offer-minimumHours" className="text-[15px] font-semibold">
          {t('minimum')}
        </label>
        <select
          id="offer-minimumHours"
          className={`${CONTROL} h-[54px]`}
          value={form.values.minimumHours}
          onChange={(e) => change({ minimumHours: e.target.value })}
        >
          {HOURS.map((hours) => (
            <option key={hours} value={hours}>
              {t('hours', { count: Number(hours) })}
            </option>
          ))}
        </select>
      </div>
      <fieldset
        id="offer-cancellation"
        tabIndex={-1}
        aria-describedby={errors.includes('cancellation') ? 'offer-cancellation-error' : undefined}
        className="grid gap-2"
      >
        <legend className="mb-1.5 text-[15px] font-semibold">
          {t('cancellation')}
          <RequiredMark />
        </legend>
        {CANCELLATIONS.map((value) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3">
            <input
              type="radio"
              name="offer-cancellation"
              value={value}
              checked={form.values.cancellation === value}
              onChange={() => change({ cancellation: value })}
              className="mt-1 size-4 shrink-0 accent-primary"
            />
            <span>
              <span className="block font-semibold">{t(`cancellations.${value}`)}</span>
              <span className="block text-sm text-muted-foreground">{t(`refunds.${value}`)}</span>
            </span>
          </label>
        ))}
        <p className="text-sm text-muted-foreground">{t('businessFails')}</p>
        {errors.includes('cancellation') ? (
          <p id="offer-cancellation-error" className="text-sm font-medium text-destructive">
            {t('errors.cancellation')}
          </p>
        ) : null}
      </fieldset>
      <div className="grid gap-1.5">
        <label htmlFor="offer-conditions" className="text-[15px] font-semibold">
          {t('conditionsLabel')}
        </label>
        <textarea
          id="offer-conditions"
          rows={3}
          maxLength={CONDITIONS_MAX}
          className={`${CONTROL} py-2`}
          aria-invalid={errors.includes('conditions') ? true : undefined}
          aria-describedby={errors.includes('conditions') ? 'offer-conditions-error' : undefined}
          value={form.values.conditions}
          onChange={(e) => change({ conditions: e.target.value })}
        />
        {errors.includes('conditions') ? (
          <p id="offer-conditions-error" className="text-sm font-medium text-destructive">
            {t('errors.conditions')}
          </p>
        ) : null}
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-[15px] font-semibold">{t('discount.legend')}</legend>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={form.values.discount}
            onChange={(e) => change({ discount: e.target.checked })}
            className="size-4 shrink-0 accent-primary"
          />
          {t('discount.use')}
        </label>
        {form.values.discount ? (
          <>
            <TextField
              id="offer-percent"
              label={t('discount.percent')}
              required
              inputMode="numeric"
              autoComplete="off"
              hint={t('discount.percentHint')}
              min={DISCOUNT_MIN}
              max={DISCOUNT_MAX}
              value={form.values.percent}
              onChange={(e) => change({ percent: e.target.value })}
              error={error('percent')}
            />
            <div
              id="offer-days"
              tabIndex={-1}
              role="group"
              aria-label={t('discount.days')}
              aria-describedby={errors.includes('days') ? 'offer-days-error' : undefined}
              className="flex flex-wrap gap-2"
            >
              {WEEKDAYS.map((day) => (
                <label key={day} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3">
                  <input
                    type="checkbox"
                    checked={form.values.days.includes(day)}
                    onChange={(e) => {
                      const kept = WEEKDAYS.filter((d) => (d === day ? e.target.checked : form.values.days.includes(d)));
                      change({ days: kept.join('') });
                    }}
                    className="size-4 shrink-0 accent-primary"
                  />
                  {t(`days.${day}`)}
                </label>
              ))}
            </div>
            {errors.includes('days') ? (
              <p id="offer-days-error" className="text-sm font-medium text-destructive">
                {t('errors.days')}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              {(['from', 'to'] as const).map((key) => (
                <div key={key} className="grid gap-1.5">
                  <label htmlFor={`offer-${key}`} className="text-[15px] font-semibold">
                    {t(`discount.${key}`)}
                  </label>
                  <select
                    id={`offer-${key}`}
                    className={`${CONTROL} h-[54px]`}
                    value={form.values[key]}
                    onChange={(e) => change({ [key]: e.target.value })}
                  >
                    {TIMES.map((time) => (
                      <option key={time} value={time}>
                        {time}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">{t('discount.toHint')}</p>
          </>
        ) : null}
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant={published ? 'default' : 'outline'} disabled={busy}>
          {t(published ? 'saveChanges' : 'save')}
        </Button>
        {published ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await actions.pause();
                succeed('paused');
              })
            }
          >
            {t('pause')}
          </Button>
        ) : (
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const saved = await save();
                if (!saved) return;
                await actions.publish(saved.version);
                succeed('published');
              })
            }
          >
            {t('publish')}
          </Button>
        )}
      </div>
    </form>
  );
}

export function OfferSection({
  companyId,
  resource,
  canEdit,
}: {
  companyId: string;
  resource: Resource;
  canEdit: boolean;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.offer' });
  const offer = resource.offer;
  return (
    <section aria-labelledby="offer-heading" className={CARD}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="offer-heading" className="text-xl font-semibold">
          {t('heading')}
        </h2>
        <OfferStatusBadge status={offer?.status ?? 'DRAFT'} />
      </div>
      {offer?.status === 'PUBLISHED' ? (
        <p>
          <Link to={`/ofertas/${offer.id}`} className="font-semibold text-primary underline underline-offset-4">
            {t('see')}
          </Link>
        </p>
      ) : null}
      {canEdit ? (
        <Editor companyId={companyId} resource={resource} />
      ) : offer ? (
        <Saved offer={offer} />
      ) : (
        <p className="text-sm">{t('none')}</p>
      )}
    </section>
  );
}
