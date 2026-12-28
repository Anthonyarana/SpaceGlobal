// R2 T178: /negocios. La persona puede pertenecer a varios y elige con cuál trabaja (FR-022).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useCompanies } from './api';
import { StatusBadge } from './status-badge';

export function CompaniesPage() {
  const { t } = useTranslation('companies');
  const companies = useCompanies();

  useEffect(() => {
    document.title = `${t('list.title')} · SpaceGlobal 360`;
  }, [t]);

  let body: React.ReactNode;
  if (companies.isPending) {
    body = (
      <LoadingBlock label={t('list.loading')} className="rounded-xl border bg-background p-4 sm:p-5">
        <div className="flex h-7 items-center">
          <Skeleton className="h-4.5 w-52" />
        </div>
        <div className="mt-2 flex h-5 items-center gap-2">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-5 w-40 rounded-full" />
        </div>
      </LoadingBlock>
    );
  } else if (companies.isError) {
    body = (
      <div role="alert" className="grid gap-3 rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
        <p>{t('list.unavailable')}</p>
        <Button type="button" variant="outline" className="justify-self-start" onClick={() => void companies.refetch()}>
          {t('list.retry')}
        </Button>
      </div>
    );
  } else if (companies.data.length === 0) {
    body = <p className="rounded-xl border bg-background p-5 sm:p-6">{t('list.empty')}</p>;
  } else {
    body = (
      <ul className="grid gap-3">
        {companies.data.map((c) => (
          <li key={c.id}>
            <Link
              to={`/negocios/${c.id}`}
              className="grid gap-2 rounded-xl border bg-background p-4 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5"
            >
              <span className="text-lg font-semibold break-words">{c.legalName}</span>
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {t(`role.${c.myRole}`)}
                <StatusBadge status={c.verificationStatus} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="companies-title" className="grid gap-6">
      <h1 id="companies-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
        {t('list.title')}
      </h1>
      {body}
      <Button asChild className="justify-self-start">
        <Link to="/negocios/nuevo">{t('list.new')}</Link>
      </Button>
    </section>
  );
}
