// Campo de texto accesible de los formularios de cuenta (WCAG 2.2: 1.3.1, 3.3.1, 3.3.2, 4.1.2): etiqueta
// asociada, ayuda y error unidos con aria-describedby, y marca visible si es obligatorio.
import { cn } from '@/lib/utils';
import { RequiredMark } from '@/components/forms/required-mark';

export function TextField({
  id,
  label,
  hint,
  error,
  ...props
}: React.ComponentProps<'input'> & { id: string; label: string; hint?: string; error?: string | undefined }) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label htmlFor={id} className="text-[15px] font-semibold">
          {label}
        </label>
        {props.required ? <RequiredMark /> : null}
      </div>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
          error && 'border-destructive',
        )}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
