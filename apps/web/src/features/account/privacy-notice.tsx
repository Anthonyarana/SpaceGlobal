// Aviso de privacidad mostrado en la pantalla antes de guardar datos (FR-006, FR-044, FR-045).
import type { LegalDocument } from '@spaceglobal/contracts';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { LegalText } from './legal-text';

export function PrivacyNotice({ privacy }: { privacy: LegalDocument }) {
  const { t } = useTranslation('account');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="grid gap-2 rounded-lg border bg-canvas p-3 sm:p-4">
      <h2 id={titleId} className="flex items-center gap-2 text-lg font-semibold">
        {t('register.privacyTitle')}
        {privacy.isDraft ? (
          <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-medium">{t('register.draft')}</span>
        ) : null}
      </h2>
      <p className="text-sm text-muted-foreground">{t('register.privacyIntro')}</p>
      {/* Región desplazable alcanzable con el teclado (WCAG 2.1.1). */}
      <div tabIndex={0} role="group" aria-labelledby={titleId} className="max-h-64 overflow-y-auto rounded-md border bg-background p-2.5 sm:p-3">
        <LegalText source={privacy.content} headingOffset={2} />
      </div>
    </section>
  );
}
