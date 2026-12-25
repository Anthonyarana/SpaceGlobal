import type { VerificationStatus } from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';

export function StatusBadge({ status }: { status: VerificationStatus }) {
  const { t } = useTranslation('companies');
  return (
    <span className="inline-block rounded-full bg-soft px-2 py-0.5 text-xs font-medium text-foreground">
      {t(`status.${status}`)}
    </span>
  );
}
