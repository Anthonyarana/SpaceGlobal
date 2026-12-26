// R2B T330: /negocios/:id/verificacion. Quien administra ve los documentos, el estado y el historial; un miembro,
// solo el estado (spec 003, FR-017, FR-025).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import { useCompany } from './api';
import { DocumentsSection } from './documents-section';
import { VerificationPanel } from './verification-panel';

export function VerificationPage() {
  const { t } = useTranslation('companies');
  const { companyId = '' } = useParams();
  const company = useCompany(companyId);
  const title = t('documents.pageTitle');

  useEffect(() => {
    document.title = `${title} · SpaceGlobal 360`;
  }, [title]);

  const back = (
    <Link
      to={company.data ? `/negocios/${companyId}` : '/negocios'}
      className="justify-self-start text-sm font-semibold text-primary underline underline-offset-4"
    >
      {company.data ? t('establishments.back') : t('detail.back')}
    </Link>
  );
  const heading = <h1 className="text-[32px] leading-[1.1] font-bold tracking-tight break-words sm:text-[40px]">{title}</h1>;

  if (company.isPending) {
    return (
      <div className="grid gap-6">
        {back}
        <h1 className="sr-only">{title}</h1>
        <LoadingBlock label={t('detail.loading')} className="grid gap-6">
          <SkeletonTitle />
          <SkeletonRows rows={3} />
        </LoadingBlock>
      </div>
    );
  }
  if (!company.data) {
    return (
      <div className="grid gap-6">
        {heading}
        <p role="alert">{t(company.error?.status === 404 ? 'detail.notFound' : 'list.unavailable')}</p>
        {back}
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      {back}
      {heading}
      <p className="font-medium break-words">{company.data.legalName}</p>
      <VerificationPanel companyId={companyId} />
      {company.data.myRole === 'ADMINISTRATOR' ? (
        <DocumentsSection companyId={companyId} />
      ) : (
        <p className="text-sm text-muted-foreground">{t('documents.memberOnly')}</p>
      )}
    </div>
  );
}
