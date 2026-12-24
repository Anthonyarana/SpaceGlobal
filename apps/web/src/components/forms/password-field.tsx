// T047: campo de contraseña accesible (FR-030; WCAG 2.2: 1.3.1, 3.3.1, 3.3.8, 4.1.2).
// - Permite pegar y usar gestores de contraseñas: no bloquea eventos y usa el `autocomplete` correcto.
// - Un botón conmutador muestra u oculta lo escrito. Su nombre no cambia ("Mostrar contraseña"): el estado lo
//   anuncia aria-pressed, y el texto visible está contenido en el nombre (WCAG 2.5.3).
// - Los errores se asocian al campo con aria-describedby y aria-invalid.
import { type ComponentProps, forwardRef, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { RequiredMark } from '@/components/forms/required-mark';

type PasswordFieldProps = Omit<ComponentProps<'input'>, 'type'> & {
  label: string;
  hint?: string;
  error?: string | undefined;
  autoComplete: 'new-password' | 'current-password';
};

export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(
  { label, hint, error, id, className, autoComplete, ...props },
  ref,
) {
  const { t } = useTranslation('account');
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const [visible, setVisible] = useState(false);
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label htmlFor={inputId} className="text-sm font-semibold">
          {label}
        </label>
        {props.required ? <RequiredMark /> : null}
      </div>
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <div className="flex gap-2">
        <input
          ref={ref}
          id={inputId}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
            error && 'border-destructive',
            className,
          )}
          {...props}
        />
        <button
          type="button"
          aria-controls={inputId}
          aria-pressed={visible}
          aria-label={t('password.show')}
          onClick={() => setVisible((v) => !v)}
          className="h-11 min-w-20 rounded-md border border-input bg-background px-3 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {t('password.showShort')}
        </button>
      </div>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
});
