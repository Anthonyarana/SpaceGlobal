// R4 T555 (FR-032): en la página del negocio, para quien administra: cuántas reservas nuevas hay.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useReceivedSummary } from './received-api';

/** El número de nuevas, con texto. */
export function NewCount({ companyId }: { companyId: string }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  const summary = useReceivedSummary(companyId);
  if (summary.isPending) {
    return (
      <LoadingBlock label={t('counting')}>
        <Skeleton className="h-6 w-28" />
      </LoadingBlock>
    );
  }
  if (!summary.data) return <p className="text-sm text-muted-foreground">{t('countUnavailable')}</p>;
  const count = summary.data.new;
  return count === 0 ? (
    <p className="text-sm text-muted-foreground">{t('none')}</p>
  ) : (
    <p className="justify-self-start rounded-full bg-menu px-3 py-1 text-sm font-semibold text-primary-hover">
      {t('newCount', { count })}
    </p>
  );
}

export function ReceivedCard({ companyId }: { companyId: string }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  return (
    <section
      aria-labelledby="received-card-title"
      className="grid gap-3 rounded-xl border bg-background px-5 py-4 sm:px-6"
    >
      <h2 id="received-card-title" className="text-lg font-semibold">
        {t('title')}
      </h2>
      <NewCount companyId={companyId} />
      <Button asChild variant="outline" className="justify-self-start whitespace-normal">
        <Link to={`/negocios/${companyId}/reservas`}>{t('see')}</Link>
      </Button>
    </section>
  );
}
