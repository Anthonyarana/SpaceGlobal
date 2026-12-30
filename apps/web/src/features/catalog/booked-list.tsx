// R4 T530 (FR-012): con BOOKED, qué reservas estorban: fecha, horas y cantidad, en la hora del lugar. Sin datos de quien
// reservó.
import { type Blocking, blockingSchema } from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';
import { longDate } from '@/features/public/dates';

/** La lista que viene con un BOOKED, o `null` si no la trae. */
export const blockingOf = (error: unknown): Blocking | null =>
  blockingSchema.safeParse((error as { problem?: { current?: unknown } }).problem?.current).data ?? null;

export function BookedList({ blocking }: { blocking: Blocking }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.booked' });
  const { bookings, total } = blocking;
  return (
    <>
      <ul aria-label={t('label')} className="mt-2 grid gap-1">
        {bookings.map(({ id, from, to, quantity }) => {
          const values = { date: longDate(from.slice(0, 10)), from: from.slice(11), to: to.slice(11), quantity };
          return (
            <li key={id} className="first-letter:uppercase">
              {t(from.slice(0, 10) === to.slice(0, 10) ? 'item' : 'itemNextDay', values)}
            </li>
          );
        })}
      </ul>
      {total > bookings.length ? <p className="mt-1">{t('more', { total, shown: bookings.length })}</p> : null}
    </>
  );
}
