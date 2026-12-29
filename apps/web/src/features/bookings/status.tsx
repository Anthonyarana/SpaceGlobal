import type { BookingStatus } from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';
import { Badge, type BadgeTone } from '@/components/ui/badge';

const TONES: Record<BookingStatus, BadgeTone> = {
  HELD: 'wait',
  EXPIRED: 'neutral',
  CONFIRMED: 'ok',
  COMPLETED: 'neutral',
  ANNULLED: 'bad',
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'bookings.status' });
  return <Badge tone={TONES[status]}>{t(status)}</Badge>;
}
