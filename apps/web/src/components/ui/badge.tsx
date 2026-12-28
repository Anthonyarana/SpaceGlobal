// T451: etiqueta de estado. Siempre lleva icono y texto, para no depender solo del color (WCAG 1.4.1).
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONES = {
  ok: { style: 'bg-ok-soft text-ok', icon: 'm5 12.500 4.500 4.500L19 7.500' },
  wait: { style: 'bg-menu text-primary-hover', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2' },
  bad: { style: 'bg-destructive-soft text-destructive', icon: 'M12 4 2.500 20h19ZM12 10v4.500M12 17.200v.1' },
  neutral: { style: 'bg-muted text-muted-foreground', icon: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z' },
} as const;

export type BadgeTone = keyof typeof TONES;

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-sm leading-tight font-semibold', TONES[tone].style)}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={TONES[tone].icon} />
      </svg>
      {children}
    </span>
  );
}
