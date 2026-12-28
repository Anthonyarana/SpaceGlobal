// /terminos: los textos vigentes, para leerlos en cualquier momento, con o sin cuenta.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useLegalDocuments } from './api';
import { LegalBody } from './terms-dialog';

export function TermsPage() {
  const { t } = useTranslation('account');
  const legal = useLegalDocuments();
  const find = (type: 'TERMS' | 'PRIVACY') => legal.data?.find((d) => d.type === type && d.locale.startsWith('es'));
  const terms = find('TERMS');
  const privacy = find('PRIVACY');

  useEffect(() => {
    document.title = `${t('terms.title')} · SpaceGlobal 360`;
  }, [t]);

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">{t('terms.title')}</h1>
      {legal.isPending ? (
        <LoadingBlock label={t('register.loadingLegal')} className="grid gap-3">
          <Skeleton className="h-6 w-64 max-w-full" />
          <Skeleton className="h-72 rounded-lg" />
        </LoadingBlock>
      ) : terms && privacy ? (
        <LegalBody terms={terms} privacy={privacy} headingOffset={1} />
      ) : (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{t('register.legalUnavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void legal.refetch()}>
            {t('register.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}
