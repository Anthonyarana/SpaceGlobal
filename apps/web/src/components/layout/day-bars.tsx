// Dibujo de un día por horas: la idea central del servicio. Bajas = ocupadas, medias = libres, altas y amarillas =
// ociosas. Es un ejemplo, no datos reales, y así lo dice su descripción.
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

type Hour = 'busy' | 'free' | 'idle';
const HOURS: readonly Hour[] = [
  'busy',
  'free',
  'free',
  'busy',
  'busy',
  'free',
  'free',
  'idle',
  'idle',
  'idle',
  'free',
  'busy',
  'busy',
  'free',
  'busy',
];
const HEIGHT: Record<Hour, number> = { busy: 14, free: 86, idle: 150 };
const STEP = 24;
const BASE = 176;

export function DayBars({ className }: { className?: string }) {
  const { t } = useTranslation();
  const idleX = HOURS.indexOf('idle') * STEP;
  return (
    <svg
      viewBox={`0 0 ${HOURS.length * STEP} 200`}
      role="img"
      aria-label={t('dayBars.description')}
      className={cn('w-full', className)}
    >
      <text x={idleX + 1.5 * STEP - 2} y="14" textAnchor="middle" className="fill-primary-foreground text-[12px] font-semibold">
        {t('dayBars.idle')}
      </text>
      {HOURS.map((hour, i) => (
        <rect
          key={i}
          x={i * STEP}
          y={BASE - HEIGHT[hour]}
          width={STEP - 4}
          height={HEIGHT[hour]}
          rx="3"
          style={{ animationDelay: `${i * 30}ms` }}
          className={cn('day-bar', hour === 'idle' ? 'fill-idle' : hour === 'free' ? 'fill-soft' : 'fill-soft/45')}
        />
      ))}
      {(
        [
          [0, '7:00', 'start'],
          [idleX, '14:00', 'start'],
          [HOURS.length * STEP - 4, '21:00', 'end'],
        ] as const
      ).map(([x, label, anchor]) => (
        <text key={label} x={x} y="194" textAnchor={anchor} className="fill-primary-foreground text-[11px]">
          {label}
        </text>
      ))}
    </svg>
  );
}
