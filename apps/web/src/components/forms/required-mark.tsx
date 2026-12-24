// Marca visible de campo obligatorio (WCAG 3.3.2). La introducción del formulario explica el asterisco. Se oculta
// al lector de pantalla porque el campo ya lleva `required`, que se anuncia como "obligatorio".
import { useTranslation } from 'react-i18next';

export function RequiredMark() {
  const { t } = useTranslation('account');
  return (
    <span data-required-mark aria-hidden="true" className="ml-0.5 font-semibold text-destructive">
      {t('register.requiredMark')}
    </span>
  );
}
