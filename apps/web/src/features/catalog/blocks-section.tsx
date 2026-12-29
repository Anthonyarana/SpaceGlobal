// R3 T436 (FR-006, FR-010 a FR-012, FR-040): periodos en que no se alquila, en la hora del lugar. Si algo falla o
// vence la sesión, lo escrito sigue ahí; reintentar no crea otro bloqueo.
import {
  type Block,
  type Blocking,
  blockingSchema,
  BLOCK_TYPES,
  type BlockType,
  localDateTimeSchema,
  ReservationProblemCode,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RequiredMark } from '@/components/forms/required-mark';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { BookedList } from './booked-list';
import { type Picked, UnitPicker } from './inventory-section';
import { useBlockActions, useBlocks } from './reservations-api';
import { TIMES, ZoneName } from './schedule-section';

const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';
const CONTROL =
  'h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base aria-invalid:border-destructive focus-visible:outline-2 focus-visible:outline-offset-2';
/** Lo escrito es la hora del lugar: se lee y se muestra como UTC para que el navegador no la mueva. */
const DATE = new Intl.DateTimeFormat('es-EC', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});
const show = (local: string) => DATE.format(new Date(`${local}:00Z`));

interface Values {
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  type: BlockType | '';
  some: boolean;
  picked: Picked[];
}
const EMPTY: Values = { fromDate: '', fromTime: '', toDate: '', toTime: '', type: '', some: false, picked: [] };

type Problem =
  | 'dates'
  | 'year'
  | 'type'
  | 'units'
  | 'before'
  | 'past'
  | 'unitGone'
  | 'limit'
  | 'booked'
  | 'mismatch'
  | 'session'
  | 'forbidden'
  | 'unverified'
  | 'notFound'
  | 'unsure'
  | 'unsureCancel'
  | 'otherCancel'
  | 'other';

function problemOf(failure: ApiError): Problem {
  if (failure.status === 401) return 'session';
  if (failure.code === ReservationProblemCode.COMPANY_NOT_VERIFIED) return 'unverified';
  if (failure.status === 403) return 'forbidden';
  if (failure.status === 404) return 'notFound';
  if (failure.code === ReservationProblemCode.END_BEFORE_START) return 'before';
  if (failure.code === ReservationProblemCode.BLOCK_IN_THE_PAST) return 'past';
  if (failure.code === ReservationProblemCode.UNIT_NOT_IN_RESOURCE) return 'unitGone';
  if (failure.code === ReservationProblemCode.BLOCK_LIMIT) return 'limit';
  if (failure.code === ReservationProblemCode.BLOCK_MISMATCH) return 'mismatch';
  if (failure.code === ReservationProblemCode.BOOKED) return 'booked';
  // Sin respuesta, o un fallo a medias: pudo quedar guardado.
  const unavailable = failure.code === 'SERVICE_UNAVAILABLE';
  return failure.status === 0 || (failure.status >= 500 && !unavailable) ? 'unsure' : 'other';
}

function BlockList({
  items,
  onCancel,
}: {
  items: Block[];
  /** Sin él, solo se mira. */
  onCancel: ((block: Block) => Promise<void>) | undefined;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.blocks' });
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const questionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asking) questionRef.current?.focus();
  }, [asking]);

  if (items.length === 0) return <p className="text-sm">{t('empty')}</p>;
  return (
    <ul aria-label={t('list')} className="grid">
      {items.map((block) => (
        <li key={block.id} className="grid justify-items-start gap-1 border-b py-3 last:border-b-0">
          <p className="text-sm font-medium">{t('period', { from: show(block.from), to: show(block.to) })}</p>
          <p className="text-sm text-muted-foreground">
            {t(`types.${block.type}`)} ·{' '}
            {block.unitCount === 0 ? t('whole') : t('units', { count: block.unitCount })}
          </p>
          {!onCancel ? null : asking === block.id ? (
            <div
              ref={questionRef}
              tabIndex={-1}
              role="group"
              aria-label={t('cancelQuestion')}
              className="grid gap-2 outline-none"
            >
              <p className="text-sm">{t('cancelQuestion')}</p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    void onCancel(block).finally(() => {
                      setBusy(false);
                      setAsking(null);
                    });
                  }}
                >
                  {t('cancelConfirm')}
                </Button>
                <Button type="button" variant="outline" onClick={() => setAsking(null)}>
                  {t('keep')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              aria-label={t('cancelLabel', { from: show(block.from) })}
              onClick={() => setAsking(block.id)}
            >
              {t('cancel')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function BlocksSection({
  companyId,
  resourceId,
  hasUnits,
  canEdit,
}: {
  companyId: string;
  resourceId: string;
  hasUnits: boolean;
  canEdit: boolean;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.blocks' });
  const query = useBlocks(resourceId);
  const actions = useBlockActions(resourceId);
  const [values, setValues] = useState(EMPTY);
  /** El id del bloqueo nuevo: reintentar no crea otro. */
  const [id, setId] = useState(() => crypto.randomUUID());
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Con `booked`: lo que estorba. */
  const [booked, setBooked] = useState<Blocking | null>(null);
  const [done, setDone] = useState<'saved' | 'cancelled' | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(0);
  const messageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice > 0) messageRef.current?.focus();
  }, [notice]);

  const change = (next: Partial<Values>) => {
    setValues((v) => ({ ...v, ...next }));
    setDone(null);
  };
  const fail = (key: Problem) => {
    setProblem(key);
    setNotice((n) => n + 1);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    setDone(null);
    const { fromDate, fromTime, toDate, toTime, type, some, picked } = values;
    if (!fromDate || !fromTime || !toDate || !toTime) return fail('dates');
    const from = `${fromDate}T${fromTime}`;
    const to = `${toDate}T${toTime}`;
    // Un año de 5 cifras, por ejemplo: el servidor no lo admite.
    if (![from, to].every((v) => localDateTimeSchema.safeParse(v).success)) return fail('year');
    if (to <= from) return fail('before');
    if (!type) return fail('type');
    if (some && picked.length === 0) return fail('units');
    setBusy(true);
    try {
      await actions.create({ id, from, to, type, unitIds: some ? picked.map((p) => p.id) : [] });
      setValues(EMPTY);
      setId(crypto.randomUUID());
      setDone('saved');
      setNotice((n) => n + 1);
    } catch (error) {
      const key = problemOf(error as ApiError);
      // Ese id ya quedó con otros datos: lo que se envíe después, tras verlo, es otro bloqueo.
      if (key === 'mismatch') setId(crypto.randomUUID());
      if (key === 'unitGone') change({ picked: [] });
      if (key === 'booked') setBooked(blockingSchema.safeParse((error as ApiError).problem?.current).data ?? null);
      fail(key);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (block: Block) => {
    setProblem(null);
    setDone(null);
    try {
      await actions.cancel(block.id);
      setDone('cancelled');
      setNotice((n) => n + 1);
    } catch (error) {
      const key = problemOf(error as ApiError);
      fail(key === 'unsure' ? 'unsureCancel' : key === 'other' ? 'otherCancel' : key);
    }
  };

  const label = (field: string, text: string) => (
    <div className="flex items-baseline">
      <label htmlFor={`block-${field}`} className="text-[15px] font-semibold">
        {text}
      </label>
      <RequiredMark />
    </div>
  );
  const date = (field: 'fromDate' | 'toDate') => (
    <div className="grid gap-1.5">
      {label(field, t(field))}
      <input
        id={`block-${field}`}
        type="date"
        required
        max="2099-12-31"
        value={values[field]}
        onChange={(e) => change({ [field]: e.target.value })}
        className={CONTROL}
      />
    </div>
  );
  const select = (field: 'fromTime' | 'toTime' | 'type', options: Array<{ value: string; label: string }>) => (
    <div className="grid gap-1.5">
      {label(field, t(field))}
      <select
        id={`block-${field}`}
        required
        value={values[field]}
        onChange={(e) => change({ [field]: e.target.value })}
        className={CONTROL}
      >
        <option value="">{t('choose')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
  const times = TIMES.map((time) => ({ value: time, label: time }));

  return (
    <section aria-labelledby="blocks-title" className={CARD}>
      <h2 id="blocks-title" className="text-xl font-semibold">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('intro')} {query.data ? <ZoneName timeZone={query.data.timeZone} /> : null}
      </p>
      <div ref={messageRef} tabIndex={-1} className="grid gap-2 outline-none empty:hidden">
        {done ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t(done)}
          </p>
        ) : null}
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`problems.${problem}`)}
            {problem === 'booked' && booked ? <BookedList blocking={booked} /> : null}
          </div>
        ) : null}
      </div>
      {query.data ? (
        <BlockList items={query.data.items} onCancel={canEdit ? cancel : undefined} />
      ) : query.isError ? (
        <div className="grid justify-items-start gap-2">
          <p className="text-sm">{t('unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <LoadingBlock label={t('loading')}>
          <SkeletonRows rows={2} />
        </LoadingBlock>
      )}
      {canEdit ? (
        <form noValidate aria-labelledby="block-form-title" onSubmit={(e) => void submit(e)} className="grid gap-4">
          <h3 id="block-form-title" className="font-semibold">
            {t('formTitle')}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {date('fromDate')}
            {select('fromTime', times)}
            {date('toDate')}
            {select('toTime', times)}
          </div>
          {select(
            'type',
            BLOCK_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) })),
          )}
          {hasUnits ? (
            <fieldset className="grid min-w-0 gap-1">
              <legend className="mb-1 text-[15px] font-semibold">{t('which')}</legend>
              <div className="flex flex-wrap gap-x-6">
                {[false, true].map((some) => (
                  <label key={String(some)} className="flex min-h-11 items-center gap-2">
                    <input
                      type="radio"
                      name="block-which"
                      checked={values.some === some}
                      onChange={() => change({ some })}
                      className="size-5"
                    />
                    {t(some ? 'some' : 'whole')}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {hasUnits && values.some ? (
            <UnitPicker
              id="block-units"
              companyId={companyId}
              resourceId={resourceId}
              picked={values.picked}
              error={undefined}
              onChange={(picked) => change({ picked })}
            />
          ) : null}
          <Button type="submit" className="justify-self-start" disabled={busy}>
            {busy ? t('saving') : t('submit')}
          </Button>
        </form>
      ) : null}
    </section>
  );
}
