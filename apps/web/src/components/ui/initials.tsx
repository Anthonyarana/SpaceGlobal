// R3 T413: iniciales para quien no tiene imagen (FR-034). Son un adorno: el nombre va escrito al lado.
import { cn } from '@/lib/utils';

/** No cuentan: "Salones del Río" es SR. */
const CONNECTORS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e']);

export function initialsOf(name: string): string {
  const all = name.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = all.filter((word) => !CONNECTORS.has(word.toLowerCase()));
  return (words.length ? words : all)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('')
    .toUpperCase();
}

export function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('grid size-24 shrink-0 place-items-center rounded-full bg-soft text-3xl font-bold text-primary', className)}
    >
      {initialsOf(name)}
    </span>
  );
}
