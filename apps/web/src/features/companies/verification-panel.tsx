// R2 T182: estado de verificación de un negocio, lo que permite y, para quien administra, su historial (FR-031;
// historia 5, escenarios 4 y 5).
import type { VerificationEntry } from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { useVerification } from './api';
import { StatusBadge } from './status-badge';

/** Con la zona horaria de la cuenta, como los consentimientos de "Mi cuenta"; no la del navegador. */
function formatDate(iso: string, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function Entry({ entry, timeZone }: { entry: VerificationEntry; timeZone: string | undefined }) {
  const { t } = useTranslation('companies');
  // El personal aparece como "SpaceGlobal", sin nombre (spec 003, FR-025).
  const who =
    entry.responsible === 'SYSTEM'
      ? t('verification.system')
      : entry.responsible === 'STAFF'
        ? 'SpaceGlobal'
        : (entry.responsibleName ?? t('verification.someone'));
  return (
    <li className="grid gap-1 border-t py-3.5">
      <p className="font-medium break-words">
        {t([`verification.reasons.${entry.reason}` as 'verification.reasons.default', 'verification.reasons.default'])}
      </p>
      <p className="text-sm text-muted-foreground break-words">
        <time dateTime={entry.occurredAt}>{formatDate(entry.occurredAt, timeZone)}</time> · {who}
      </p>
      {entry.note ? (
        <p className="rounded-md bg-soft p-3 text-sm break-words whitespace-pre-line">
          <strong>{t('verification.note')}</strong> {entry.note}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {t('verification.entryStatus', { status: t(`status.${entry.status}`) })}
      </p>
    </li>
  );
}

export function VerificationPanel({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const verification = useVerification(companyId);
  const timeZone = useMe().data?.timeZone;
  const data = verification.data;

  return (
    <section aria-labelledby="verification-title" className="rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="verification-title" className="text-lg font-semibold">
        {t('verification.title')}
      </h2>
      {verification.isPending ? (
        <LoadingBlock label={t('verification.loading')} className="grid gap-3 pt-3">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-16 w-full" />
        </LoadingBlock>
      ) : !data ? (
        <div className="grid justify-items-start gap-3 pt-2">
          <p role="alert">{t('verification.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void verification.refetch()}>
            {t('list.retry')}
          </Button>
        </div>
      ) : (
        <>
          <p className="pt-3">
            <StatusBadge status={data.status} />
          </p>
          <p className="pt-1 text-sm text-muted-foreground">{t(`verification.explanation.${data.status}`)}</p>
          {data.history ? (
            <>
              <h3 id="history-title" className="pt-5 pb-2 text-base font-semibold">
                {t('verification.history')}
              </h3>
              <ol aria-labelledby="history-title">
                {data.history.map((entry) => (
                  <Entry key={`${entry.occurredAt}-${entry.reason}`} entry={entry} timeZone={timeZone} />
                ))}
              </ol>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
