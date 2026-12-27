// R2 T178: /negocios/:id. Datos del negocio y corrección para quien administra (FR-015, FR-023; historia 2,
// escenarios 10, 11 y 16). El estado y el historial de verificación van en su propio panel.
import { type Company, CompanyProblemCode } from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { useLocationNames } from '@/features/location/location-fields';
import { LogoCard } from '@/features/catalog/logo-card';
import { PublicNameCard } from '@/features/catalog/public-name-card';
import { useCompany, useUpdateCompany } from './api';
import { CompanyForm } from './company-form';
import { VerificationPanel } from './verification-panel';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b py-3.5 last:border-b-0 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words sm:col-span-2">{children}</dd>
    </div>
  );
}

function Details({ company }: { company: Company }) {
  const { t } = useTranslation('companies');
  const { countryName } = useLocationNames();
  const { country, division, city } = company.location;
  const town = geo.city(country, division, city);
  const place = [town ? cityLabel(town).primary : undefined, geo.division(country, division)?.name, countryName(country)]
    .filter(Boolean)
    .join(', ');
  return (
    <dl className="rounded-xl border bg-background px-5 py-2 sm:px-6">
      <Row label={t('form.taxpayerType')}>{t(`types.${company.taxpayerType}`)}</Row>
      <Row label={t('form.taxId')}>{company.taxId}</Row>
      <Row label={t('detail.location')}>{place}</Row>
      <Row label={t('form.address')}>{company.address}</Row>
    </dl>
  );
}

export function CompanyPage() {
  const { t } = useTranslation('companies');
  const { companyId = '' } = useParams();
  const company = useCompany(companyId);
  const update = useUpdateCompany(companyId);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  // Tras un conflicto se muestran arriba los datos actuales, para compararlos con lo escrito (igual que en "Mi cuenta").
  const [conflict, setConflict] = useState(false);
  const name = company.data?.legalName;

  useEffect(() => {
    document.title = `${name ?? t('detail.title')} · SpaceGlobal 360`;
  }, [name, t]);

  const back = (
    <Link to="/negocios" className="justify-self-start text-sm font-semibold text-primary underline underline-offset-4">
      {t('detail.back')}
    </Link>
  );

  if (company.isPending) {
    return (
      <div className="grid gap-6">
        {back}
        <h1 className="sr-only">{t('detail.title')}</h1>
        <LoadingBlock label={t('detail.loading')} className="grid gap-6">
          <SkeletonTitle />
          <SkeletonRows rows={4} />
        </LoadingBlock>
      </div>
    );
  }
  if (!company.data) {
    return (
      <div className="grid gap-6">
        <h1 className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">{t('detail.title')}</h1>
        <p role="alert">{t(company.error?.status === 404 ? 'detail.notFound' : 'list.unavailable')}</p>
        {back}
      </div>
    );
  }

  const data = company.data;
  return (
    <section aria-labelledby="company-title" className="grid gap-6">
      {back}
      <h1 id="company-title" className="text-[32px] leading-[1.1] font-bold tracking-tight break-words sm:text-[40px]">
        {data.legalName}
      </h1>
      {saved ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t('detail.saved')}
        </p>
      ) : null}
      {editing ? (
        <>
          <h2 id="company-edit-title" className="text-lg font-semibold">
            {t('detail.editTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('detail.editIntro')}</p>
          {conflict ? <Details company={data} /> : null}
          <CompanyForm
            company={data}
            labelledBy="company-edit-title"
            submitLabel={t('form.save')}
            onCancel={() => setEditing(false)}
            onSubmit={async (_, changed) => {
              if (Object.keys(changed).length === 0) {
                setEditing(false);
                return;
              }
              try {
                await update.mutateAsync({ ...changed, version: data.version });
              } catch (error) {
                // Se cargan los datos actuales sin borrar lo escrito; guardar otra vez usa la versión nueva.
                if ((error as ApiError).code === CompanyProblemCode.VERSION_CONFLICT) {
                  await company.refetch();
                  setConflict(true);
                }
                throw error;
              }
              setEditing(false);
              setSaved(true);
            }}
          />
        </>
      ) : (
        <>
          <Details company={data} />
          <div className="flex flex-wrap gap-3">
            {data.myRole === 'ADMINISTRATOR' ? (
              <Button
                type="button"
                onClick={() => {
                  setSaved(false);
                  setConflict(false);
                  setEditing(true);
                }}
              >
                {t('detail.edit')}
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link to={`/negocios/${companyId}/verificacion`}>{t('documents.open')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={`/negocios/${companyId}/establecimientos`}>{t('establishments.title')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={`/negocios/${companyId}/equipo`}>{t('team.title')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={`/negocios/${companyId}/recursos`}>{t('resources.title')}</Link>
            </Button>
          </div>
          <PublicNameCard
            companyId={companyId}
            canManage={data.myRole === 'ADMINISTRATOR'}
            verified={data.verificationStatus === 'VERIFIED'}
          />
          <LogoCard
            companyId={companyId}
            name={data.legalName}
            canManage={data.myRole === 'ADMINISTRATOR'}
            verified={data.verificationStatus === 'VERIFIED'}
          />
          {/* Va al final: su historial llega después y así no empuja los datos ni los botones. */}
          <VerificationPanel companyId={companyId} />
        </>
      )}
    </section>
  );
}
