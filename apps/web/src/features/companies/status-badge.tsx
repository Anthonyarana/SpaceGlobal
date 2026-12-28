import type { VerificationStatus } from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';
import { Badge, type BadgeTone } from '@/components/ui/badge';

const TONE: Record<VerificationStatus, BadgeTone> = {
  PENDING: 'wait',
  IN_REVIEW: 'wait',
  OBSERVED: 'bad',
  AWAITING_DECISION: 'wait',
  VERIFIED: 'ok',
  REJECTED: 'bad',
  SUSPENDED: 'bad',
};

export function StatusBadge({ status }: { status: VerificationStatus }) {
  const { t } = useTranslation('companies');
  return <Badge tone={TONE[status]}>{t(`status.${status}`)}</Badge>;
}
