// Lista desplegable con búsqueda. Solo se puede elegir una opción de la lista: lo escrito nunca es el valor
// (FR-004, FR-005).
import { useState } from 'react';
import { RequiredMark } from '@/components/forms/required-mark';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface Option {
  value: string;
  label: string;
  /** Segunda línea, p. ej. la cabecera de un cantón. */
  secondary?: string | undefined;
}

export interface SearchSelectProps {
  id: string;
  label: string;
  value: string;
  options: readonly Option[];
  /** Las opciones que coinciden con lo escrito. */
  filter: (query: string) => readonly Option[];
  onSelect: (value: string) => void;
  placeholder: string;
  searchLabel: string;
  emptyText: string;
  /** Texto de la opción que deja el campo vacío; solo en campos opcionales. */
  clearLabel?: string | undefined;
  required?: boolean;
  disabled?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  buttonRef?: React.Ref<HTMLButtonElement> | undefined;
}

export function SearchSelect({
  id,
  label,
  value,
  options,
  filter,
  onSelect,
  placeholder,
  searchLabel,
  emptyText,
  clearLabel,
  required,
  disabled,
  hint,
  error,
  buttonRef,
}: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((o) => o.value === value);
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery('');
  };
  const choose = (next: string) => {
    onSelect(next);
    change(false);
  };

  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label id={`${id}-label`} htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {required ? <RequiredMark /> : null}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <Popover open={open} onOpenChange={change}>
        <PopoverTrigger asChild>
          <button
            id={id}
            ref={buttonRef}
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-required={required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            aria-labelledby={`${id}-label ${id}-value`}
            disabled={disabled}
            className={cn(
              'flex h-11 items-center rounded-md border bg-background px-3 text-left text-base focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50',
              error && 'border-destructive',
            )}
          >
            <span id={`${id}-value`} className={cn('truncate', !selected && 'text-muted-foreground')}>
              {selected?.label ?? placeholder}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent>
          <Command shouldFilter={false} label={searchLabel}>
            <CommandInput value={query} onValueChange={setQuery} placeholder={searchLabel} />
            <CommandList>
              <CommandEmpty>{emptyText}</CommandEmpty>
              {clearLabel && value && !query ? (
                <CommandItem value="-" onSelect={() => choose('')}>
                  {clearLabel}
                </CommandItem>
              ) : null}
              {filter(query).map((o) => (
                <CommandItem key={o.value} value={o.value} onSelect={() => choose(o.value)}>
                  <span className="block">{o.label}</span>
                  {o.secondary ? <span className="block text-xs text-muted-foreground">{o.secondary}</span> : null}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
