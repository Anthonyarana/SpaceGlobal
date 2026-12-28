// R3 T429 (FR-005, FR-042): el historial de inventario, que solo ve quien administra. No se edita; solo se puede quitar
// la nota.
import type { Movement } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { useInventoryActions, useMovements } from './resources-api';

function formatDate(iso: string, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(new Date(iso));
}

export function MovementHistory({
  companyId,
  resourceId,
  canEdit,
}: {
  companyId: string;
  resourceId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.inventory' });
  const { t: tr } = useTranslation('companies', { keyPrefix: 'resources' });
  const timeZone = useMe().data?.timeZone;
  const [page, setPage] = useState(1);
  const query = useMovements(companyId, resourceId, page);
  const actions = useInventoryActions(companyId, resourceId);
  /** El movimiento cuya nota se está por quitar. */
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'removed' | 'failed' | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (asking) questionRef.current?.focus();
  }, [asking]);

  const remove = async (movementId: string) => {
    setBusy(true);
    setResult(null);
    try {
      await actions.removeNote(movementId);
      setAsking(null);
      setResult('removed');
      titleRef.current?.focus();
    } catch {
      setResult('failed');
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    setAsking(null);
    titleRef.current?.focus();
  };
  const go = (to: number) => {
    setAsking(null);
    setResult(null);
    setPage(to);
    titleRef.current?.focus();
  };

  const entry = (m: Movement) => {
    const date = formatDate(m.createdAt, timeZone);
    const codes = m.codes.join(', ');
    const rest = m.quantity - m.codes.length;
    return (
      <li key={m.id} className="grid min-w-0 gap-1 border-b py-3 text-sm last:border-b-0">
        <p className="text-base font-semibold">
          {t(`what.${m.direction ?? m.type}`, { count: m.quantity })} {t(`because.${m.reason}`)}
        </p>
        <p className="text-muted-foreground">
          <time dateTime={m.createdAt}>{date}</time>
          {m.by ? ` · ${m.by}` : ''}
        </p>
        {m.to ? (
          <p>
            {m.from.length > 0
              ? t('history.route', { from: m.from.join(', '), to: m.to })
              : t('history.toOnly', { to: m.to })}
          </p>
        ) : null}
        <p className="[overflow-wrap:anywhere]">{rest > 0 ? t('history.codes_more', { codes, count: rest }) : codes}</p>
        {m.note !== null ? (
          <>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{t('history.note', { text: m.note })}</p>
            {!canEdit ? null : asking === m.id ? (
              <div
                ref={questionRef}
                tabIndex={-1}
                role="group"
                aria-label={t('history.removeNote')}
                className="grid gap-2 outline-none"
              >
                <p className="font-medium">{t('history.removeQuestion')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={busy} onClick={() => void remove(m.id)}>
                    {t('history.removeConfirm')}
                  </Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={cancel}>
                    {tr('cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="justify-self-start"
                aria-label={t('history.removeNoteLabel', { date })}
                disabled={busy}
                onClick={() => {
                  setResult(null);
                  setAsking(m.id);
                }}
              >
                {t('history.removeNote')}
              </Button>
            )}
          </>
        ) : null}
      </li>
    );
  };

  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <section aria-labelledby="history-title" className="grid gap-3 rounded-xl border bg-background p-4 sm:p-6">
      <h2 id="history-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t('history.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('history.intro')}</p>
      {result === 'removed' ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t('history.noteRemoved')}
        </p>
      ) : result === 'failed' ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('problems.other')}
        </p>
      ) : null}
      {data ? (
        data.total === 0 ? (
          <p>{t('history.empty')}</p>
        ) : (
          <>
            <ul>{data.items.map(entry)}</ul>
            {pages > 1 ? (
              <nav aria-label={t('history.title')} className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" disabled={page <= 1} onClick={() => go(page - 1)}>
                  {t('history.newer')}
                </Button>
                <p>{t('history.page', { page, pages })}</p>
                <Button type="button" variant="outline" disabled={page >= pages} onClick={() => go(page + 1)}>
                  {t('history.older')}
                </Button>
              </nav>
            ) : null}
          </>
        )
      ) : query.isError ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert">{t('history.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {tr('retry')}
          </Button>
        </div>
      ) : (
        <LoadingBlock label={t('history.loading')}>
          <SkeletonRows rows={3} />
        </LoadingBlock>
      )}
    </section>
  );
}
