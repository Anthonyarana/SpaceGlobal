// Términos y condiciones en una sola ventana, con el aviso de privacidad al final (FR-005, FR-006). El botón se activa
// al llegar al final del texto: la constancia es que se mostró entero, no que se haya leído.
import type { LegalDocument } from '@spaceglobal/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LegalText } from './legal-text';

/** Los textos seguidos: los dos, o solo el que haya cambiado. `headingOffset` los encaja debajo del título que los presenta. */
export function LegalBody({
  terms,
  privacy,
  headingOffset,
}: {
  terms?: LegalDocument | undefined;
  privacy?: LegalDocument | undefined;
  headingOffset: number;
}) {
  return (
    <div className="grid gap-8">
      {terms ? <LegalText source={terms.content} headingOffset={headingOffset} /> : null}
      {privacy ? (
        <div className={terms ? 'border-t pt-8' : undefined}>
          <LegalText source={privacy.content} headingOffset={headingOffset} />
        </div>
      ) : null}
    </div>
  );
}

/** Se monta abierta. `onClose` llega también con Escape; `onAccept`, solo con el botón al final del texto. */
export function TermsDialog({
  terms,
  privacy,
  onAccept,
  onClose,
  secondary,
}: {
  terms?: LegalDocument | undefined;
  privacy?: LegalDocument | undefined;
  onAccept: () => void;
  onClose: () => void;
  /** En lugar de "Cerrar": al entrar, salir sin aceptar. */
  secondary?: { label: string; onClick: () => void };
}) {
  const { t } = useTranslation('account');
  const titleId = useId();
  const hintId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [reachedEnd, setReachedEnd] = useState(false);
  const title = t(terms ? 'terms.title' : 'terms.privacyTitle');

  const checkEnd = () => {
    const box = body.current;
    // El margen absorbe los decimales del zoom.
    if (box && box.scrollTop + box.clientHeight >= box.scrollHeight - 16) setReachedEnd(true);
  };

  useEffect(() => {
    // La ventana nativa retiene el foco, se cierra con Escape y al cerrarse devuelve el foco a la casilla.
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    body.current?.focus();
    checkEnd();
  }, []);

  const accept = () => {
    if (!reachedEnd) {
      // Todavía no se mostró entero: avanza una pantalla. Así también se llega al final con el teclado o el lector.
      body.current?.scrollBy({ top: body.current.clientHeight * 0.9 });
      return;
    }
    onAccept();
    dialog.current?.close();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto hidden max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl flex-col rounded-xl border bg-background p-0 text-foreground shadow-lg backdrop:bg-foreground/60 open:flex"
    >
      <h2 id={titleId} className="border-b px-5 py-4 text-xl font-semibold sm:px-6">
        {title}
      </h2>
      {/* Región desplazable alcanzable con el teclado (WCAG 2.1.1). */}
      <div
        ref={body}
        tabIndex={0}
        role="group"
        aria-labelledby={titleId}
        onScroll={checkEnd}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 focus-visible:-outline-offset-2 sm:px-6"
      >
        <LegalBody terms={terms} privacy={privacy} headingOffset={2} />
      </div>
      <div className="grid gap-3 border-t px-5 py-4 sm:px-6">
        <p id={hintId} role="status" className="text-sm text-muted-foreground">
          {t(reachedEnd ? 'terms.ready' : 'terms.scroll')}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            aria-disabled={!reachedEnd}
            aria-describedby={hintId}
            className={reachedEnd ? undefined : 'opacity-50'}
            onClick={accept}
          >
            {t('terms.accept')}
          </Button>
          <Button type="button" variant="outline" onClick={secondary ? secondary.onClick : () => dialog.current?.close()}>
            {secondary?.label ?? t('terms.close')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
