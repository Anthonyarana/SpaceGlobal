// T451: el logo, una S dentro de una G (docs/design/logo.svg). Es un adorno: el nombre va escrito al lado.
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

const G = 'M48.72 16.94A22.5 22.5 0 1 0 54.5 32H46';
const S = 'M34.99 23.04A6.1 6.1 0 1 0 29.6 32A6.1 6.1 0 1 1 24.21 40.96';

export function Logo({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span translate="no" className={cn('flex items-center gap-2 font-extrabold sm:gap-2.5 tracking-[-0.03em] whitespace-nowrap', className)}>
      <svg viewBox="0 0 64 64" className="size-[30px] shrink-0 sm:size-[34px]" aria-hidden="true">
        <rect width="64" height="64" rx="17" className="fill-primary" />
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={G} className="stroke-white" strokeWidth="5.6" />
          <path d={S} className="stroke-idle" strokeWidth="5.2" />
        </g>
      </svg>
      {t('app.name')}
    </span>
  );
}
