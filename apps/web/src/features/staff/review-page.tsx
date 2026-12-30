// R2B T338: /interno/negocios/:companyId (spec 003, US4). Se muestra lo que había al abrir: si cambia por debajo, se
// avisa y la persona decide cuándo verlo, así nunca decide sobre algo que no miró (FR-024). Lo escrito en un motivo
// vive aquí y no se borra si algo falla, si vence la sesión o si la acción deja de corresponder.
import {
  type AnnulmentPreview as AnnulmentPreviewData,
  annulmentPreviewSchema,
  type CompanyDecision,
  REVIEW_NOTE_MAX,
  reviewNoteSchema,
  type ReviewDetail,
  ReviewProblemCode,
} from '@spaceglobal/contracts';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBeforeUnload, useBlocker, useParams } from 'react-router';
import { StaffPublicName } from '@/features/catalog/staff-public-name';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { type ApiError, request, useMe } from '@/features/account/api';
import { RESERVATIONS_API } from '@/features/catalog/reservations-api';
import { StatusBadge } from '@/features/companies/status-badge';
import { useLocationNames } from '@/features/location/location-fields';
import { BackLink } from '@/components/ui/back-link';
import { Alert } from './alert';
import { reviewDocumentUrl, useReview, useReviewAction } from './reviews-api';

const DATE = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short' });

type NoteKind = 'OBSERVE' | 'REJECT' | 'SUSPEND' | 'REACTIVATE';
/** Cada motivo que se puede estar escribiendo: `OBSERVE:<documento>` o la decisión. */
type Notes = Record<string, string>;
type Done = 'APPROVE_DOCUMENT' | 'OBSERVE' | 'finish' | CompanyDecision['decision'];

interface Actions {
  busy: boolean;
  notes: Notes;
  open: string | null;
  setOpen: (key: string | null) => void;
  write: (key: string, text: string) => void;
  run: (path: string, body: object, done: Done, key?: string) => void;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b py-3 last:border-b-0 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words sm:col-span-2">{children}</dd>
    </div>
  );
}

/** El formulario de un motivo, para observar un documento o decidir sobre el negocio. */
function NoteForm({
  kind,
  noteKey,
  actions,
  onSubmit,
}: {
  kind: NoteKind;
  noteKey: string;
  actions: Actions;
  onSubmit: (note: string) => void;
}) {
  const { t } = useTranslation('staff');
  const [invalid, setInvalid] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = `motivo-${noteKey}`;
  useEffect(() => area.current?.focus(), []);

  return (
    <form
      noValidate
      aria-label={t(`reviews.note.${kind}`)}
      className="grid gap-2 rounded-lg bg-soft p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const note = reviewNoteSchema.safeParse(actions.notes[noteKey] ?? '');
        setInvalid(!note.success);
        if (note.success) onSubmit(note.data);
        else area.current?.focus();
      }}
    >
      <label htmlFor={id} className="text-[15px] font-semibold">
        {t(`reviews.note.${kind}`)}
      </label>
      <textarea
        id={id}
        ref={area}
        rows={4}
        maxLength={REVIEW_NOTE_MAX}
        value={actions.notes[noteKey] ?? ''}
        onChange={(event) => {
          setInvalid(false);
          actions.write(noteKey, event.target.value);
        }}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-ayuda`}
        className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
      />
      <p id={`${id}-ayuda`} className={invalid ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
        {t(invalid ? 'reviews.noteError' : 'reviews.noteHint')}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={actions.busy}>
          {actions.busy ? t('reviews.sending') : t(`reviews.submit.${kind}`)}
        </Button>
        {/* Cerrar no borra lo escrito: se recupera al abrir otra vez. */}
        <Button type="button" variant="outline" onClick={() => actions.setOpen(null)}>
          {t('reviews.cancel')}
        </Button>
      </div>
    </form>
  );
}

function Documents({ detail, canReview, actions }: { detail: ReviewDetail; canReview: boolean; actions: Actions }) {
  const { t } = useTranslation('staff');
  const { t: company } = useTranslation('companies');
  const [showing, setShowing] = useState<Record<string, boolean>>({});
  const seen = { version: detail.version, companyVersion: detail.companyVersion };
  const reviewing = canReview && detail.status === 'IN_REVIEW';

  return (
    <section aria-labelledby="documents-title" className="rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="documents-title" className="text-lg font-semibold">
        {t('reviews.documents')}
      </h2>
      {detail.documents.length === 0 ? (
        <p className="pt-2 text-sm text-muted-foreground">{t('reviews.noDocuments')}</p>
      ) : (
        <>
          <p className="pt-1 text-sm text-muted-foreground">{t('reviews.viewNote')}</p>
          <ul>
            {detail.documents.map((item) => {
              const name = company(`documents.types.${item.type}`);
              const key = `OBSERVE:${item.id}`;
              const url = reviewDocumentUrl(detail.companyId, item.id);
              const path = `/documents/${item.id}/review`;
              return (
                <li key={item.id} aria-label={name} className="grid gap-2 border-t py-4 first:border-t-0">
                  <h3 className="font-semibold break-words">{name}</h3>
                  <p className="text-sm text-muted-foreground">
                    {company(`documents.states.${item.state}`)} · {item.format} ·{' '}
                    {company('documents.size', { size: Math.max(1, Math.round(item.size / 1024)) })}
                  </p>
                  {item.observation ? (
                    <p className="rounded-md bg-soft p-3 text-sm break-words whitespace-pre-line">
                      <strong>{company('documents.observation')}</strong> {item.observation}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {item.format === 'PDF' ? (
                      <Button asChild variant="outline" size="sm">
                        <a href={url} download>
                          {t('reviews.download')}
                          <span className="sr-only">: {name}</span>
                        </a>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-expanded={showing[item.id] === true}
                        onClick={() => setShowing((all) => ({ ...all, [item.id]: !all[item.id] }))}
                      >
                        {t(showing[item.id] ? 'reviews.hide' : 'reviews.show')}
                        <span className="sr-only">: {name}</span>
                      </Button>
                    )}
                    {reviewing ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={actions.busy || item.state === 'APPROVED'}
                          onClick={() => actions.run(path, { decision: 'APPROVE', ...seen }, 'APPROVE_DOCUMENT')}
                        >
                          {t('reviews.accept')}
                          <span className="sr-only">: {name}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-expanded={actions.open === key}
                          onClick={() => actions.setOpen(actions.open === key ? null : key)}
                        >
                          {t('reviews.observe')}
                          <span className="sr-only">: {name}</span>
                        </Button>
                      </>
                    ) : null}
                  </div>
                  {showing[item.id] && item.format !== 'PDF' ? (
                    <img src={url} alt={company('documents.imageOf', { name })} className="max-h-96 max-w-full rounded-md border" />
                  ) : null}
                  {reviewing && actions.open === key ? (
                    <NoteForm
                      kind="OBSERVE"
                      noteKey={key}
                      actions={actions}
                      onSubmit={(note) => actions.run(path, { decision: 'OBSERVE', note, ...seen }, 'OBSERVE', key)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {reviewing ? (
        <div className="grid justify-items-start gap-2 border-t pt-4">
          <Button type="button" disabled={actions.busy || !detail.canFinish} onClick={() => actions.run('/finish', seen, 'finish')}>
            {t('reviews.finish')}
          </Button>
          {detail.canFinish ? null : <p className="text-sm text-muted-foreground">{t('reviews.finishHint')}</p>}
        </div>
      ) : null}
    </section>
  );
}

/** FR-025: cuántas reservas se anularán, antes de suspender. No saberlo no impide suspender. */
function AnnulmentPreview({ companyId }: { companyId: string }) {
  const { t } = useTranslation('staff');
  const preview = useQuery<AnnulmentPreviewData, ApiError>({
    queryKey: ['organizations', 'annulment-preview', companyId],
    queryFn: () =>
      request(
        `/staff/companies/${encodeURIComponent(companyId)}/annulment-preview`,
        (d) => annulmentPreviewSchema.parse(d),
        {},
        RESERVATIONS_API,
      ),
    // Se cuenta cada vez que se abre: un número de antes engañaría.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (preview.isError) {
    return (
      <div role="alert" className="grid justify-items-start gap-2 rounded-md border border-primary bg-background p-3">
        <p className="text-sm font-medium">{t('reviews.preview.unknown')}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void preview.refetch()}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  const count = preview.data?.count;
  return (
    <p role="status" className="rounded-md border border-primary bg-background p-3 text-sm font-medium">
      {count === undefined
        ? t('reviews.preview.loading')
        : count === 0
          ? t('reviews.preview.none')
          : t('reviews.preview.count', { count })}
    </p>
  );
}

const DECISIONS = {
  AWAITING_DECISION: ['APPROVE', 'REJECT'],
  VERIFIED: ['SUSPEND'],
  SUSPENDED: ['REACTIVATE'],
} as const;

function Decisions({ detail, actions }: { detail: ReviewDetail; actions: Actions }) {
  const { t } = useTranslation('staff');
  const seen = { version: detail.version, companyVersion: detail.companyVersion };
  const available: readonly CompanyDecision['decision'][] = DECISIONS[detail.status as keyof typeof DECISIONS] ?? [];
  if (available.length === 0) return null;
  return (
    <div className="grid gap-3">
      {detail.changedWhileSuspended ? (
        <p className="rounded-md border border-primary bg-background p-3 text-sm font-medium">{t('reviews.changedSuspended')}</p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {available.map((decision) => (
          <Button
            key={decision}
            type="button"
            variant={decision === 'REJECT' || decision === 'SUSPEND' ? 'outline' : 'default'}
            aria-expanded={actions.open === decision}
            onClick={() => actions.setOpen(actions.open === decision ? null : decision)}
          >
            {t(`reviews.${decision.toLowerCase() as 'approve'}`)}
          </Button>
        ))}
      </div>
      {available.map((decision) =>
        actions.open !== decision ? null : decision === 'APPROVE' ? (
          <div key={decision} role="group" aria-label={t('reviews.approve')} className="grid gap-3 rounded-lg bg-soft p-4">
            <p className="text-sm">{t('reviews.confirmApprove')}</p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" disabled={actions.busy} onClick={() => actions.run('/decisions', { decision, ...seen }, decision)}>
                {actions.busy ? t('reviews.sending') : t('reviews.confirm')}
              </Button>
              <Button type="button" variant="outline" onClick={() => actions.setOpen(null)}>
                {t('reviews.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <div key={decision} className="grid gap-3">
            {decision === 'SUSPEND' ? <AnnulmentPreview companyId={detail.companyId} /> : null}
            <NoteForm
              kind={decision}
              noteKey={decision}
              actions={actions}
              onSubmit={(note) => actions.run('/decisions', { decision, note, ...seen }, decision, decision)}
            />
          </div>
        ),
      )}
    </div>
  );
}

export function ReviewPage() {
  const { t } = useTranslation('staff');
  const { t: company } = useTranslation('companies');
  const { companyId = '' } = useParams();
  const review = useReview(companyId);
  const action = useReviewAction(companyId);
  const permissions = useMe().data?.permissions ?? [];
  const { placeName } = useLocationNames();
  const [shown, setShown] = useState<ReviewDetail | null>(null);
  const [notes, setNotes] = useState<Notes>({});
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ done?: Done; error?: ApiError }>({});

  // Lo que se ve es lo que había al abrir (o lo que dejó la última acción propia).
  if (review.data && (shown === null || shown.companyId !== review.data.companyId)) setShown(review.data);

  const writing = Object.values(notes).some((note) => note.trim() !== '');
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      writing && currentLocation.pathname !== nextLocation.pathname && !window.confirm(t('reviews.leave')),
  );
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);
  useBeforeUnload((event) => {
    if (writing) event.preventDefault();
  });
  useEffect(() => {
    document.title = `${t('reviews.detailTitle')} · SpaceGlobal 360`;
  }, [t]);

  // Con la sesión vencida la página sigue ahí: lo escrito no se pierde.
  if (!shown && review.error?.status === 404) return <NotFoundPage />;
  if (!shown && review.isError) {
    return (
      <div role="alert" className="mx-auto grid w-full max-w-3xl justify-items-start gap-3 px-4 py-14">
        <p>{t('reviews.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void review.refetch()}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  if (!shown) return <PrivatePageSkeleton label={t('reviews.detailLoading')} rows={6} />;

  const latest = review.data ?? shown;
  const stale = latest.version !== shown.version || latest.companyVersion !== shown.companyVersion;

  const showCurrent = async () => {
    const { data } = await review.refetch();
    if (data) setShown(data);
    setOpen(null);
    setMessage({});
  };

  const actions: Actions = {
    busy: action.isPending,
    notes,
    open,
    setOpen,
    write: (key, text) => setNotes((all) => ({ ...all, [key]: text })),
    run: (path, body, done, key) => {
      setMessage({});
      action.mutate(
        { path, body },
        {
          onSuccess: (data) => {
            setShown(data);
            setOpen(null);
            if (key) setNotes((all) => ({ ...all, [key]: '' }));
            setMessage({ done });
          },
          onError: (error) => {
            setMessage({ error });
            // Alguien se adelantó: se muestra cómo está ahora; lo escrito se conserva.
            if (error.code === ReviewProblemCode.REVIEW_CHANGED || error.code === ReviewProblemCode.REVIEW_NOT_ALLOWED) {
              void review.refetch().then(({ data }) => data && setShown(data));
            }
          },
        },
      );
    },
  };

  const failure = (error: ApiError) => {
    if (error.code === ReviewProblemCode.REVIEW_CHANGED) return t('reviews.errors.changed');
    if (error.code === ReviewProblemCode.REVIEW_NOT_ALLOWED) return t('reviews.errors.notAllowed');
    if (error.code === ReviewProblemCode.REVIEW_INCOMPLETE) return t('reviews.errors.incomplete');
    if (error.status === 401 || error.status === 404) return t('reviews.errors.session');
    return t('reviews.errors.unavailable');
  };

  const canReview = permissions.includes('DOCUMENTOS_REVISAR');
  const canDecide = permissions.includes('NEGOCIOS_DECIDIR');
  // Un motivo cuya acción ya no está en pantalla: se deja a la vista para copiarlo.
  const offered = new Set<string>([
    ...(canReview && shown.status === 'IN_REVIEW' ? shown.documents.map((d) => `OBSERVE:${d.id}`) : []),
    ...(canDecide ? (DECISIONS[shown.status as keyof typeof DECISIONS] ?? []) : []),
  ]);
  const orphans = Object.entries(notes).filter(([key, note]) => note.trim() !== '' && !offered.has(key));

  const place = placeName(shown.location);

  return (
    <section aria-labelledby="review-title" className="mx-auto grid w-full max-w-4xl content-start gap-6 px-4 py-7 sm:px-8 sm:py-9">
      <div className="grid justify-items-start gap-2">
        <BackLink to={`/interno/negocios?estado=${shown.status}`}>
          {t('reviews.back')}
        </BackLink>
        <h1 id="review-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight break-words sm:text-[32px]">
          {shown.legalName}
        </h1>
        <StatusBadge status={shown.status} />
      </div>

      {stale ? (
        <div role="status" className="grid justify-items-start gap-2 rounded-md border border-primary bg-background p-3">
          <p className="text-sm font-medium">{t('reviews.stale')}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void showCurrent()}>
            {t('reviews.showCurrent')}
          </Button>
        </div>
      ) : null}
      {message.error ? <Alert>{failure(message.error)}</Alert> : null}
      <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium empty:hidden">
        {message.done ? t(`reviews.done.${message.done}`) : ''}
      </p>

      <section aria-label={t('reviews.data')} className="rounded-xl border bg-background px-5 py-2 sm:px-6">
        <dl>
          <Row label={t('reviews.legalName')}>{shown.legalName}</Row>
          <Row label={t('reviews.taxpayerType')}>{company(`types.${shown.taxpayerType}`)}</Row>
          <Row label={t('reviews.taxId')}>{shown.taxId}</Row>
          <Row label={t('reviews.location')}>{place}</Row>
          <Row label={t('reviews.address')}>{shown.address}</Row>
        </dl>
      </section>

      <StaffPublicName companyId={companyId} />

      <Documents detail={shown} canReview={canReview} actions={actions} />
      {canDecide ? <Decisions detail={shown} actions={actions} /> : null}

      {orphans.map(([key, note]) => (
        <div key={key} className="grid gap-2 rounded-lg bg-soft p-4">
          <label htmlFor={`guardado-${key}`} className="text-[15px] font-semibold">
            {t('reviews.kept')}
          </label>
          <textarea
            id={`guardado-${key}`}
            readOnly
            rows={3}
            value={note}
            className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base"
          />
          <p className="text-sm text-muted-foreground">{t('reviews.keptHint')}</p>
          <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => actions.write(key, '')}>
            {t('reviews.discard')}
          </Button>
        </div>
      ))}

      <section aria-labelledby="history-title" className="rounded-xl border bg-background px-5 py-4 sm:px-6">
        <h2 id="history-title" className="text-lg font-semibold">
          {t('reviews.history')}
        </h2>
        <ol>
          {shown.history.map((entry) => (
            <li key={`${entry.occurredAt}-${entry.reason}`} className="grid gap-1 border-t py-3">
              <p className="font-medium">
                {company([`verification.reasons.${entry.reason}` as 'verification.reasons.default', 'verification.reasons.default'])}
              </p>
              <p className="text-sm text-muted-foreground">
                <time dateTime={entry.occurredAt}>{DATE.format(new Date(entry.occurredAt))}</time> ·{' '}
                {entry.responsible === 'STAFF'
                  ? 'SpaceGlobal'
                  : entry.responsible === 'SYSTEM'
                    ? company('verification.system')
                    : shown.legalName}
              </p>
              {entry.note ? <p className="text-sm break-words whitespace-pre-line">{entry.note}</p> : null}
            </li>
          ))}
        </ol>
      </section>
    </section>
  );
}
