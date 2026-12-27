// R3 T407: en el panel, el nombre público del negocio y los anteriores, con fecha, para detectar a quien se haga pasar
// por otro (FR-035).
import { useTranslation } from 'react-i18next';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useStaffProfile } from './api';

const DATE = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeStyle: 'short' });

export function StaffPublicName({ companyId }: { companyId: string }) {
  const { t } = useTranslation('staff');
  const profile = useStaffProfile(companyId);
  return (
    <section aria-labelledby="public-name-title" className="rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="public-name-title" className="text-lg font-semibold">
        {t('reviews.publicName.title')}
      </h2>
      {profile.isPending ? (
        <LoadingBlock label={t('reviews.publicName.loading')} className="py-3">
          <Skeleton className="h-6 w-2/3" />
        </LoadingBlock>
      ) : !profile.data ? (
        <p role="alert" className="py-3">
          {t('reviews.publicName.unavailable')}
        </p>
      ) : profile.data.history.length === 0 ? (
        <p className="py-3">{t('reviews.publicName.none')}</p>
      ) : (
        <ol>
          {profile.data.history.map((entry, index) => (
            <li key={entry.since} className="grid gap-1 border-t py-3 first:border-t-0">
              <p className="font-medium break-words">{entry.publicName}</p>
              <p className="text-sm text-muted-foreground">
                {index === 0 ? <strong>{t('reviews.publicName.current')} · </strong> : null}
                <time dateTime={entry.since}>{t('reviews.publicName.since', { date: DATE.format(new Date(entry.since)) })}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
