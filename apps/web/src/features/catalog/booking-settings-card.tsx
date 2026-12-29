// R4 T513 (FR-022, FR-023, FR-040): en el negocio, cuánto antes se puede reservar y el tiempo libre entre reservas. Se
// guarda sobre la versión que se abrió; si otra persona cambió algo, se muestra lo actual y lo escrito sigue ahí.
import { type BookingSettings, bookingSettingsInputSchema, GAP_MINUTES, ReservationProblemCode } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { useBookingSettings } from './reservations-api';

type Problem = 'session' | 'forbidden' | 'conflict' | 'unavailable';

function problemOf(failure: ApiError): Problem {
  if (failure.status === 401) return 'session';
  if (failure.code === ReservationProblemCode.VERSION_CONFLICT) return 'conflict';
  return failure.status === 403 || failure.status === 404 ? 'forbidden' : 'unavailable';
}

function useTexts() {
  const { t } = useTranslation('companies', { keyPrefix: 'bookingSettings' });
  const notice = (hours: number) => t('hours', { count: hours });
  const gap = (minutes: number) => (minutes === 0 ? t('gapNone') : t('minutes', { count: minutes }));
  return { t, notice, gap };
}

function Form({
  settings,
  save,
  reload,
}: {
  settings: BookingSettings;
  save: (body: BookingSettings) => Promise<BookingSettings>;
  /** Las reglas de ahora, o `undefined` si no se pudieron pedir. */
  reload: () => Promise<BookingSettings | undefined>;
}) {
  const { t, notice, gap } = useTexts();
  const [hours, setHours] = useState(String(settings.noticeHours));
  const [minutes, setMinutes] = useState(String(settings.gapMinutes));
  // La versión que se abrió; después de un choque, la que se mostró en el aviso. Si los datos se vuelven a pedir por otra
  // cosa, no cambia: guardar pisaría sin avisar lo que puso otra persona.
  const [opened, setOpened] = useState(settings);
  const [invalid, setInvalid] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const messageRef = useRef<HTMLDivElement>(null);
  // Al guardar o fallar, el foco pasa al aviso.
  useEffect(() => {
    if (saved || problem) messageRef.current?.focus();
  }, [saved, problem]);

  const submit = async () => {
    setProblem(null);
    setSaved(false);
    const parsed = bookingSettingsInputSchema.safeParse({
      noticeHours: /^\s*\d+\s*$/.test(hours) ? Number(hours) : 0,
      gapMinutes: Number(minutes),
      version: opened.version,
    });
    setInvalid(!parsed.success);
    if (!parsed.success) return document.getElementById('booking-notice')?.focus();
    setBusy(true);
    try {
      setOpened(await save(parsed.data));
      setSaved(true);
    } catch (error) {
      const found = problemOf(error as ApiError);
      const current = found === 'conflict' ? await reload() : undefined;
      if (current) setOpened(current);
      setProblem(found === 'conflict' && !current ? 'unavailable' : found);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div ref={messageRef} tabIndex={-1} className="outline-none empty:hidden">
        {saved ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t('saved')}
          </p>
        ) : null}
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            <p>{t(`problems.${problem}`)}</p>
            {problem === 'conflict' ? (
              <p>{t('current', { notice: notice(opened.noticeHours), gap: gap(opened.gapMinutes) })}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      <TextField
        id="booking-notice"
        label={t('notice')}
        required
        inputMode="numeric"
        autoComplete="off"
        hint={t('noticeHint')}
        value={hours}
        onChange={(e) => {
          setSaved(false);
          setHours(e.target.value);
        }}
        error={invalid ? t('errors.notice') : undefined}
      />
      <div className="grid gap-1.5">
        <label htmlFor="booking-gap" className="text-[15px] font-semibold">
          {t('gap')}
        </label>
        <select
          id="booking-gap"
          className="h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base"
          value={minutes}
          onChange={(e) => {
            setSaved(false);
            setMinutes(e.target.value);
          }}
        >
          {GAP_MINUTES.map((value) => (
            <option key={value} value={value}>
              {gap(value)}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" className="justify-self-start" disabled={busy}>
        {t('save')}
      </Button>
    </form>
  );
}

export function BookingSettingsCard({
  companyId,
  canManage,
  verified,
}: {
  companyId: string;
  canManage: boolean;
  verified: boolean;
}) {
  const { t, notice, gap } = useTexts();
  const { query, save } = useBookingSettings(companyId);
  const data = query.data;
  return (
    <section aria-labelledby="booking-settings" className="grid gap-4 rounded-xl border bg-background p-4 sm:p-6">
      <div className="grid gap-1">
        <h2 id="booking-settings" className="text-xl font-semibold">
          {t('heading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      {query.isPending ? (
        <LoadingBlock label={t('loading')}>
          <SkeletonRows rows={2} />
        </LoadingBlock>
      ) : !data ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert">{t('problems.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : canManage && verified ? (
        <Form settings={data} save={save} reload={async () => {
            const again = await query.refetch();
            return again.isError ? undefined : again.data;
          }} />
      ) : (
        <>
          <p>{t('current', { notice: notice(data.noticeHours), gap: gap(data.gapMinutes) })}</p>
          {canManage ? <p className="text-sm text-muted-foreground">{t('unverified')}</p> : null}
        </>
      )}
    </section>
  );
}
