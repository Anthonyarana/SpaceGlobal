// R3 T420: /negocios/:id/recursos, "Mis recursos". Los ve todo el equipo del negocio; registra quien administra un
// negocio verificado.
import { isService, type ResourceSummary } from '@spaceglobal/contracts';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { Illustration } from '@/components/illustration/illustration';
import type { SceneKind } from '@/components/illustration/scene';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useCompany } from '@/features/companies/api';
import { CategoryDrawing } from './category-drawing';
import { photoUrl, useCategories, useResources } from './resources-api';

/** El dibujo de un recurso sin foto. */
const SCENES: Record<string, SceneKind> = {
  OFFICE: 'office',
  AUDITORIUM: 'auditorium',
};

function Card({ companyId, item, category }: { companyId: string; item: ResourceSummary; category: string }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  return (
    <li className="relative grid min-w-0 content-start gap-2 rounded-xl border bg-background p-3 focus-within:outline-2 focus-within:outline-offset-2">
      {item.photo ? (
        <img
          src={photoUrl(companyId, item.id, item.photo.id)}
          alt=""
          width={item.photo.width}
          height={item.photo.height}
          className="aspect-[4/3] h-auto w-full rounded-lg object-cover"
        />
      ) : item.kind === 'SPACE' ? (
        <Illustration kind={SCENES[item.categoryCode] ?? 'meetingRoom'} className="aspect-[4/3]" />
      ) : (
        <CategoryDrawing code={item.categoryCode} />
      )}
      <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
        {/* El enlace cubre la tarjeta entera. */}
        <Link to={`/negocios/${companyId}/recursos/${item.id}`} className="outline-none after:absolute after:inset-0">
          {item.name}
        </Link>
      </h2>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {[category, item.establishmentName].filter(Boolean).join(' · ')}
      </p>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-medium">{t('draft')}</span>
        {item.quantity === undefined ? null : (
          <span>
            {isService(item.kind)
              ? t('serves', { quantity: item.quantity })
              : t('unitCount', { count: item.quantity })}
          </span>
        )}
        <span className="text-muted-foreground">{t('photoCount', { count: item.photoCount })}</span>
      </p>
      {item.establishmentActive ? null : <p className="text-sm text-muted-foreground">{t('inactivePlace')}</p>}
    </li>
  );
}

export function ResourcesPage() {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  const { companyId = '' } = useParams();
  const state = useLocation().state as { archived?: boolean } | null;
  const company = useCompany(companyId);
  const list = useResources(companyId);
  const categories = useCategories();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const archived = state?.archived === true;

  useEffect(() => {
    document.title = `${t('title')} · SpaceGlobal 360`;
  }, [t]);
  const loaded = list.data !== undefined && company.data !== undefined;
  useEffect(() => {
    if (archived && loaded) noticeRef.current?.focus();
  }, [archived, loaded]);

  const admin = company.data?.myRole === 'ADMINISTRATOR';
  const verified = company.data?.verificationStatus === 'VERIFIED';

  let body: React.ReactNode;
  if (list.isPending || company.isPending) {
    body = (
      <LoadingBlock label={t('loading')} className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </LoadingBlock>
    );
  } else if (!list.data || !company.data || list.error?.status === 404) {
    body = (
      <div className="grid justify-items-start gap-3">
        <p role="alert">{t(list.error?.status === 404 ? 'notFound' : 'unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void list.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
  } else {
    body = (
      <>
        {!admin ? null : verified ? (
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link to={`/negocios/${companyId}/recursos/nuevo`}>{t('register')}</Link>
            </Button>
            <Button asChild variant="outline" className="h-auto min-h-10 whitespace-normal py-2">
              <Link to={`/negocios/${companyId}/recursos/nuevo?clase=otro`}>{t('registerItem')}</Link>
            </Button>
          </div>
        ) : (
          <p className="rounded-xl border bg-background p-5">{t('unverified')}</p>
        )}
        {list.data.length === 0 ? (
          <p className="rounded-xl border bg-background p-5">{t('empty')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {list.data.map((item) => (
              <Card
                key={item.id}
                companyId={companyId}
                item={item}
                category={categories.data?.find((c) => c.code === item.categoryCode)?.name ?? ''}
              />
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="resources-title" className="grid gap-6">
      <Link
        to={`/negocios/${companyId}`}
        className="justify-self-start text-sm font-semibold text-primary underline underline-offset-4"
      >
        {t('backToCompany')}
      </Link>
      <h1 id="resources-title" className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
        {t('title')}
      </h1>
      {archived ? (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role="status"
          className="rounded-md bg-soft p-3 text-sm font-medium outline-none"
        >
          {t('archived')}
        </p>
      ) : null}
      {body}
    </section>
  );
}
