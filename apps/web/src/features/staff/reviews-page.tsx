// R2B T338: /interno/negocios (spec 003, US4). El servidor decide: sin el permiso responde 404 y aquí se ve "página
// no encontrada".
import { type VerificationStatus, verificationStatusSchema, REVIEW_PAGE_SIZE } from '@spaceglobal/contracts';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { StatusBadge } from '@/features/companies/status-badge';
import { BackLink } from '@/components/ui/back-link';
import { useReviews } from './reviews-api';

const DATE = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short' });

export function ReviewsPage() {
  const { t } = useTranslation('staff');
  const { t: company } = useTranslation('companies');
  const [params, setParams] = useSearchParams();
  const permissions = useMe().data?.permissions ?? [];
  // Quien solo decide empieza por lo que le toca.
  const onlyDecides = permissions.includes('NEGOCIOS_DECIDIR') && !permissions.includes('DOCUMENTOS_REVISAR');
  const chosen = verificationStatusSchema.safeParse(params.get('estado'));
  const status: VerificationStatus = chosen.success ? chosen.data : onlyDecides ? 'AWAITING_DECISION' : 'IN_REVIEW';
  const page = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1);
  const reviews = useReviews(status, page);

  useEffect(() => {
    document.title = `${t('reviews.title')} · SpaceGlobal 360`;
  }, [t]);

  if (reviews.error?.status === 404) return <NotFoundPage />;
  const pages = Math.max(1, Math.ceil((reviews.data?.total ?? 0) / REVIEW_PAGE_SIZE));

  return (
    <section aria-labelledby="reviews-title" className="mx-auto grid w-full max-w-4xl content-start gap-6 px-4 py-7 sm:px-8 sm:py-9">
      <div className="grid justify-items-start gap-2">
        <BackLink to="/interno">
          {t('accounts.back')}
        </BackLink>
        <h1 id="reviews-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('reviews.title')}
        </h1>
        <p className="text-muted-foreground">{t('reviews.intro')}</p>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="review-status" className="text-[15px] font-semibold">
          {t('reviews.filter')}
        </label>
        <select
          id="review-status"
          value={status}
          onChange={(event) => setParams({ estado: event.target.value })}
          className="h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-72"
        >
          {verificationStatusSchema.options.map((option) => (
            <option key={option} value={option}>
              {company(`status.${option}`)}
            </option>
          ))}
        </select>
      </div>

      {reviews.data ? (
        reviews.data.items.length === 0 ? (
          <p role="status">{t('reviews.empty')}</p>
        ) : (
          <ul className="grid gap-3">
            {reviews.data.items.map((item) => (
              <li key={item.companyId} className="grid justify-items-start gap-2 rounded-xl border bg-background p-5">
                <h2 className="text-lg font-semibold break-words">{item.legalName}</h2>
                <p className="text-sm text-muted-foreground">{company(`types.${item.taxpayerType}`)}</p>
                <StatusBadge status={item.status} />
                <p className="text-sm">
                  {t('reviews.since')} <time dateTime={item.since}>{DATE.format(new Date(item.since))}</time>
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link to={`/interno/negocios/${item.companyId}`}>
                    {t('reviews.open')}
                    <span className="sr-only">: {item.legalName}</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : reviews.isError ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <p>{t('reviews.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void reviews.refetch()}>
            {t('panel.retry')}
          </Button>
        </div>
      ) : (
        <PrivatePageSkeleton label={t('reviews.loading')} rows={3} />
      )}

      {pages > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setParams({ estado: status, pagina: String(page - 1) })}>
            {t('reviews.previous')}
          </Button>
          <p className="text-sm">{t('reviews.page', { page, pages })}</p>
          <Button type="button" variant="outline" disabled={page >= pages} onClick={() => setParams({ estado: status, pagina: String(page + 1) })}>
            {t('reviews.next')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
