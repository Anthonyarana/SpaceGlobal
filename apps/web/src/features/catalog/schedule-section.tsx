// R3 T436 (FR-010 a FR-012, FR-040): el horario semanal, en la hora del lugar. Dice qué día termina cada tramo. Si
// otra persona lo cambió, se muestra lo actual y lo escrito sigue ahí.
import {
  type Blocking,
  blockingSchema,
  DAY_MINUTES,
  endOf,
  longestStretch,
  minutesOf,
  RANGES_MAX,
  ReservationProblemCode,
  type Schedule,
  type ScheduleRange,
  scheduleSchema,
  timeOf,
  WEEK_MINUTES,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { BookedList } from './booked-list';
import { useSaveSchedule, useSchedule } from './reservations-api';

const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';
const CONTROL =
  'h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2';
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const TIMES = Array.from({ length: DAY_MINUTES / 30 }, (_, i) => timeOf(i * 30));

interface Row {
  key: string;
  day: number;
  start: string;
  end: string;
}

const toRow = (r: ScheduleRange): Row => ({
  key: crypto.randomUUID(),
  day: r.day,
  start: r.start,
  end: endOf(r).time,
});

/** Si termina a la misma hora o antes de la que empieza, termina al día siguiente; a la misma hora son 24 horas. */
const toRange = ({ day, start, end }: Row): ScheduleRange => ({
  day,
  start,
  durationMinutes: (minutesOf(end) - minutesOf(start) + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES,
});

const written = (ranges: readonly ScheduleRange[]) =>
  ranges
    .map((r) => `${r.day} ${r.start} ${r.durationMinutes}`)
    .sort()
    .join();

interface Form {
  rows: Row[];
  opened: string;
  version: number;
}
const formOf = (schedule: Schedule): Form => ({
  rows: schedule.ranges.map(toRow),
  opened: written(schedule.ranges),
  version: schedule.version,
});

type Problem = 'session' | 'forbidden' | 'unverified' | 'notFound' | 'conflict' | 'minimum' | 'booked' | 'unsure' | 'other';

function problemOf(failure: ApiError): Problem {
  if (failure.status === 401) return 'session';
  if (failure.code === ReservationProblemCode.COMPANY_NOT_VERIFIED) return 'unverified';
  if (failure.status === 403) return 'forbidden';
  if (failure.status === 404) return 'notFound';
  if (failure.code === ReservationProblemCode.VERSION_CONFLICT) return 'conflict';
  if (failure.code === ReservationProblemCode.MINIMUM_DOES_NOT_FIT) return 'minimum';
  if (failure.code === ReservationProblemCode.BOOKED) return 'booked';
  // Sin respuesta pudo quedar guardado; repetirlo no choca.
  return failure.status === 0 ? 'unsure' : 'other';
}

/** En qué hora se leen el horario y los bloqueos: la del lugar, no la de quien mira. */
export function ZoneName({ timeZone }: { timeZone: string }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.schedule.zones' });
  if (timeZone === 'America/Guayaquil') return t('mainland');
  if (timeZone === 'Pacific/Galapagos') return t('galapagos');
  return t('other', { zone: timeZone });
}

function ScheduleList({ ranges, label }: { ranges: ScheduleRange[]; label: string }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.schedule' });
  if (ranges.length === 0) return <p className="text-sm">{t('empty')}</p>;
  if (longestStretch(ranges) === WEEK_MINUTES) return <p className="text-sm">{t('always')}</p>;
  const lower = (day: number) => t(`days.${day}`).toLowerCase();
  return (
    <ul aria-label={label} className="grid text-sm">
      {ranges.map((r) => {
        const end = endOf(r);
        const values = { day: t(`days.${r.day}`), from: r.start, to: end.time, next: lower(end.day) };
        const allDay = r.start === '00:00' && r.durationMinutes === DAY_MINUTES;
        const midnight = end.time === '00:00' && !allDay;
        const key = allDay ? 'allDay' : midnight ? 'midnight' : end.day === r.day ? 'sameDay' : 'nextDay';
        return (
          <li key={`${r.day}-${r.start}`} className="border-b py-2 last:border-b-0">
            {t(`item.${key}`, values)}
          </li>
        );
      })}
    </ul>
  );
}

function EndHint({ row }: { row: Row }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.schedule' });
  const range = toRange(row);
  const end = endOf(range);
  if (end.day === row.day) return null;
  const values = { day: t(`days.${end.day}`).toLowerCase(), time: end.time };
  const key =
    range.durationMinutes === DAY_MINUTES
      ? row.start === '00:00'
        ? 'wholeDay'
        : 'fullDay'
      : end.time === '00:00'
        ? 'midnight'
        : 'next';
  return <p className="text-sm font-medium sm:col-span-4">{t(`ends.${key}`, values)}</p>;
}

function Editor({ resourceId, schedule }: { resourceId: string; schedule: Schedule }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.schedule' });
  const actions = useSaveSchedule(resourceId);
  const [form, setForm] = useState(() => formOf(schedule));
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Con `booked`: lo que estorba. */
  const [booked, setBooked] = useState<Blocking | null>(null);
  const [done, setDone] = useState<'saved' | 'merged' | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(0);
  const [added, setAdded] = useState<string | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  // Si cambió en otra ventana y aquí no se tocó nada, pasa a lo actual. Con cambios sin guardar se queda sobre la
  // versión que se abrió: al guardar habrá un aviso de choque.
  if (form.version !== schedule.version && written(form.rows.map(toRange)) === form.opened) setForm(formOf(schedule));

  useEffect(() => {
    if (notice > 0) messageRef.current?.focus();
  }, [notice]);
  useEffect(() => {
    if (added) document.getElementById(`day-${added}`)?.focus();
  }, [added]);

  const change = (rows: Row[]) => {
    setForm((f) => ({ ...f, rows }));
    setDone(null);
  };
  const update = (key: string, next: Partial<Row>) =>
    change(form.rows.map((row) => (row.key === key ? { ...row, ...next } : row)));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    setDone(null);
    setBusy(true);
    const ranges = form.rows.map(toRange);
    try {
      const saved = await actions.save({ ranges, version: form.version });
      setForm(formOf(saved));
      setDone(written(saved.ranges) === written(ranges) ? 'saved' : 'merged');
    } catch (error) {
      const failure = error as ApiError;
      const current = scheduleSchema.safeParse(failure.problem?.current);
      if (current.success) {
        actions.keep(current.data);
        // Ya se ve lo actual: el próximo guardado va sobre esa versión.
        setForm((f) => ({ ...f, version: current.data.version, opened: written(current.data.ranges) }));
      }
      setBooked(blockingSchema.safeParse(failure.problem?.current).data ?? null);
      setProblem(problemOf(failure));
    } finally {
      setBusy(false);
      setNotice((n) => n + 1);
    }
  };

  const select = (
    row: Row,
    index: number,
    name: 'day' | 'start' | 'end',
    options: Array<{ value: string; label: string }>,
  ) => (
    <div className="grid gap-1.5">
      <label htmlFor={`${name}-${row.key}`} className="text-[15px] font-semibold">
        {t(name)}
        <span className="sr-only"> {t('ofRange', { n: index + 1 })}</span>
      </label>
      <select
        id={`${name}-${row.key}`}
        value={row[name]}
        onChange={(e) => update(row.key, { [name]: name === 'day' ? Number(e.target.value) : e.target.value })}
        className={CONTROL}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
  const days = DAYS.map((d) => ({ value: String(d), label: t(`days.${d}`) }));
  const times = TIMES.map((time) => ({ value: time, label: time }));

  return (
    <form noValidate aria-label={t('title')} onSubmit={(e) => void submit(e)} className="grid gap-4">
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
      {problem === 'conflict' ? (
        <div className="grid gap-2">
          <h3 className="font-semibold">{t('current')}</h3>
          <ScheduleList ranges={schedule.ranges} label={t('current')} />
        </div>
      ) : null}
      {form.rows.length === 0 ? <p className="text-sm">{t('empty')}</p> : null}
      <ul className="grid gap-3">
        {form.rows.map((row, i) => (
          <li key={row.key} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
            {select(row, i, 'day', days)}
            {select(row, i, 'start', times)}
            {select(row, i, 'end', times)}
            <Button
              type="button"
              variant="outline"
              aria-label={t('removeLabel', { n: i + 1 })}
              onClick={() => {
                change(form.rows.filter((r) => r.key !== row.key));
                addRef.current?.focus();
              }}
            >
              {t('remove')}
            </Button>
            <EndHint row={row} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button
          ref={addRef}
          type="button"
          variant="outline"
          disabled={form.rows.length >= RANGES_MAX}
          onClick={() => {
            const key = crypto.randomUUID();
            // El día siguiente, con las mismas horas: así de lunes a viernes son cinco toques.
            const last = form.rows.at(-1);
            const next = last ? { ...last, day: (last.day % 7) + 1 } : { day: 1, start: '09:00', end: '18:00' };
            change([...form.rows, { ...next, key }]);
            setAdded(key);
          }}
        >
          {t('add')}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => change(DAYS.map((day) => toRow({ day, start: '00:00', durationMinutes: DAY_MINUTES })))}
        >
          {t('setAlways')}
        </Button>
      </div>
      <Button type="submit" className="justify-self-start" disabled={busy}>
        {busy ? t('saving') : t('save')}
      </Button>
    </form>
  );
}

export function ScheduleSection({ resourceId, canEdit }: { resourceId: string; canEdit: boolean }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.schedule' });
  const query = useSchedule(resourceId);
  return (
    <section aria-labelledby="schedule-title" className={CARD}>
      <h2 id="schedule-title" className="text-xl font-semibold">
        {t('title')}
      </h2>
      {query.data ? (
        <>
          <p className="text-sm text-muted-foreground">
            <ZoneName timeZone={query.data.timeZone} />
          </p>
          {canEdit ? (
            <Editor resourceId={resourceId} schedule={query.data} />
          ) : (
            <ScheduleList ranges={query.data.ranges} label={t('title')} />
          )}
        </>
      ) : query.isError ? (
        <div className="grid justify-items-start gap-2">
          <p className="text-sm">{t('unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <LoadingBlock label={t('loading')}>
          <SkeletonRows rows={3} />
        </LoadingBlock>
      )}
    </section>
  );
}
