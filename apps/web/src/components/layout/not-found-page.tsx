import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="nf-title" className="mx-auto w-full max-w-3xl px-4 py-14">
      <h1 id="nf-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
        {t('notFound.title')}
      </h1>
      <Button asChild variant="link" className="mt-4 px-0">
        <Link to="/">{t('notFound.back')}</Link>
      </Button>
    </section>
  );
}
