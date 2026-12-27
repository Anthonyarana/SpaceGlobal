// R2B T360: /interno/textos-legales (spec 003, US8). Se escribe con botones para título, lista y negrita; "Cómo
// quedará" usa el mismo componente que ven las personas, así el texto nunca se interpreta como código (FR-043).
// Publicar usa el borrador guardado y pide confirmar. La versión la pone el sistema.
import { LEGAL_TEXT_MAX, type LegalText as LegalTextData, type LegalTextType } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useBeforeUnload, useBlocker } from 'react-router';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { ScrollX } from '@/components/ui/scroll-x';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { LegalText } from '@/features/account/legal-text';
import { Alert } from './alert';
import { useLegalChange, useLegalTexts } from './legal-api';
import { applyFormat, type Format } from './legal-format';

const DATE = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short' });

/** Lo escrito y todavía sin guardar, con la versión del borrador sobre la que se empezó. */
interface Edit {
  content: string;
  version: number | null;
}
type SetEdit = (edit: Edit | null) => void;

const stored = (text: LegalTextData) => text.draft?.content ?? text.current?.content ?? '';
/** Guardar recorta los espacios del principio y del final. */
const isUnsaved = (text: LegalTextData, edit: Edit | null) =>
  edit !== null && edit.content.replace(/\r\n?/g, '\n').trim() !== stored(text).trim();

function Editor({ text, edit, setEdit }: { text: LegalTextData; edit: Edit | null; setEdit: SetEdit }) {
  const { t } = useTranslation('staff');
  const { save, publish, latestDraft } = useLegalChange(text.type);
  // Sin nada escrito se ve lo que haya guardado, también si otra persona lo acaba de cambiar.
  const content = edit?.content ?? stored(text);
  // Si la lista se actualiza debajo, guardar no debe pisar el borrador de otra persona.
  const startedFrom = edit ? edit.version : (text.draft?.version ?? null);
  const setContent = (next: string) => setEdit(next === stored(text) ? null : { content: next, version: startedFrom });
  // La versión del borrador que se está confirmando.
  const [confirming, setConfirming] = useState<number | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const unsaved = isUnsaved(text, edit);
  const fieldId = `texto-${text.type}`;

  useEffect(() => {
    if (confirming !== null) confirmButton.current?.focus();
  }, [confirming]);

  const format = (kind: Format) => {
    const box = area.current;
    if (!box) return;
    const next = applyFormat(kind, content, box.selectionStart, box.selectionEnd, t('legal.boldSample'));
    setContent(next.text);
    requestAnimationFrame(() => {
      box.focus();
      box.setSelectionRange(next.start, next.end);
    });
  };

  const failure = (error: ApiError) => {
    if (error.code === 'LEGAL_DRAFT_CHANGED') return t('legal.errors.changed');
    if (error.code === 'LEGAL_TEXT_UNCHANGED') return t('legal.errors.unchanged');
    if (error.status === 401 || error.status === 404) return t('legal.errors.session');
    if (error.status === 400 || error.status === 413) return t('legal.errors.invalid');
    return t('legal.errors.unavailable');
  };
  const error = publish.error ?? save.error;

  return (
    <div className="grid gap-4">
      <p id={`${fieldId}-ayuda`} className="text-sm text-muted-foreground">
        {t('legal.help', { version: text.nextVersion })}
      </p>
      <div role="toolbar" aria-label={t('legal.toolbar')} className="flex flex-wrap gap-2">
        {(['heading', 'list', 'bold'] as const).map((kind) => (
          <Button key={kind} type="button" variant="outline" size="sm" onClick={() => format(kind)}>
            {t(`legal.${kind}`)}
          </Button>
        ))}
      </div>
      <div className="grid gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium">
          {t(`legal.field.${text.type}`)}
        </label>
        <textarea
          id={fieldId}
          ref={area}
          rows={14}
          maxLength={LEGAL_TEXT_MAX}
          aria-describedby={`${fieldId}-ayuda`}
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            setConfirming(null);
            save.reset();
            publish.reset();
          }}
          className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2"
        />
      </div>

      <section aria-label={t('legal.preview')} className="grid gap-2">
        <h3 className="font-semibold">{t('legal.preview')}</h3>
        <div
          tabIndex={0}
          role="group"
          aria-label={t('legal.preview')}
          className="relative max-h-96 overflow-y-auto rounded-lg border bg-soft p-4"
        >
          <LegalText source={content} headingOffset={3} />
        </div>
      </section>

      {error ? <Alert>{failure(error)}</Alert> : null}
      {save.isSuccess && !unsaved && text.draft ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t('legal.saved')}
        </p>
      ) : null}

      {confirming !== null ? (
        <div role="group" aria-labelledby={`${fieldId}-confirmar`} className="grid gap-3 rounded-lg border-2 p-4">
          <p id={`${fieldId}-confirmar`} className="font-semibold">
            {t('legal.confirmTitle', { version: text.nextVersion })}
          </p>
          <p className="text-sm">{t(`legal.confirm${text.type}`)}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              ref={confirmButton}
              type="button"
              disabled={publish.isPending}
              onClick={() =>
                publish.mutate(
                  { draftVersion: confirming },
                  { onSuccess: () => setEdit(null), onSettled: () => setConfirming(null) },
                )
              }
            >
              {publish.isPending ? t('legal.publishing') : t('legal.confirm')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirming(null)}>
              {t('legal.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={save.isPending || !unsaved || !content.trim()}
              onClick={() => {
                publish.reset();
                save.mutate(
                  { content, draftVersion: startedFrom },
                  {
                    onSuccess: ({ draftVersion }) => setEdit({ content, version: draftVersion }),
                    // Ya se avisó: si vuelve a guardar, es a sabiendas de que reemplaza lo de la otra persona.
                    onError: (failed) => {
                      if (failed.code === 'LEGAL_DRAFT_CHANGED') setEdit({ content, version: latestDraft() });
                    },
                  },
                );
              }}
            >
              {save.isPending ? t('legal.saving') : t('legal.save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={unsaved || !text.draft}
              onClick={() => {
                save.reset();
                publish.reset();
                setConfirming(text.draft?.version ?? null);
              }}
            >
              {t('legal.publish')}
            </Button>
          </div>
          {unsaved ? <p className="text-sm text-muted-foreground">{t('legal.unsaved')}</p> : null}
        </div>
      )}
      {publish.isSuccess ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t('legal.published', { version: publish.data.version })}
        </p>
      ) : null}
    </div>
  );
}

function TextCard({ text, edit, setEdit }: { text: LegalTextData; edit: Edit | null; setEdit: SetEdit }) {
  const { t } = useTranslation('staff');
  const [editing, setEditing] = useState(false);
  const title = t(`legal.type.${text.type}`);

  return (
    <li aria-label={title} className="grid min-w-0 gap-4 rounded-xl border bg-background p-5">
      <div className="grid gap-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm">{t('legal.current', { version: text.current?.version ?? '—' })}</p>
        {text.draft ? <p className="text-sm font-medium">{t('legal.hasDraft')}</p> : null}
        {!editing && isUnsaved(text, edit) ? <p className="text-sm font-medium">{t('legal.hasUnsaved')}</p> : null}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={editing}
        className="justify-self-start"
        onClick={() => setEditing(!editing)}
      >
        {editing ? t('legal.close') : t(`legal.edit.${text.type}`)}
      </Button>
      {editing ? <Editor text={text} edit={edit} setEdit={setEdit} /> : null}
      <ScrollX label={`${t('legal.history')}: ${title}`}>
        <table className="w-full border-collapse text-left text-sm">
          <caption className="pb-2 text-left font-semibold">{t('legal.history')}</caption>
          <thead>
            <tr>
              <th scope="col" className="border-b p-1.5 font-semibold">{t('legal.version')}</th>
              <th scope="col" className="border-b p-1.5 font-semibold">{t('legal.since')}</th>
              <th scope="col" className="border-b p-1.5 font-semibold">{t(`legal.people.${text.type}`)}</th>
            </tr>
          </thead>
          <tbody>
            {text.versions.map((version) => (
              <tr key={version.version}>
                <td className="border-b p-1.5">{version.version}</td>
                <td className="border-b p-1.5">{DATE.format(new Date(version.effectiveFrom))}</td>
                <td className="border-b p-1.5">{version.people}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
    </li>
  );
}

export function LegalTextsPage() {
  const { t } = useTranslation('staff');
  const texts = useLegalTexts();
  // Aquí y no en el editor: cerrarlo no borra lo escrito.
  const [edits, setEdits] = useState<Partial<Record<LegalTextType, Edit | null>>>({});
  const unsaved = texts.data?.texts.some((text) => isUnsaved(text, edits[text.type] ?? null)) ?? false;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      unsaved && currentLocation.pathname !== nextLocation.pathname && !window.confirm(t('legal.leave')),
  );
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);
  useBeforeUnload((event) => {
    if (unsaved) event.preventDefault();
  });
  useEffect(() => {
    document.title = `${t('legal.title')} · SpaceGlobal 360`;
  }, [t]);

  // Si la sesión vence con el editor abierto, la página sigue ahí para poder copiar lo escrito.
  if (!texts.data && texts.error?.status === 404) return <NotFoundPage />;
  if (!texts.data && texts.isError) {
    return (
      <div role="alert" className="mx-auto grid w-full max-w-3xl justify-items-start gap-3 px-4 py-14">
        <p>{t('legal.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void texts.refetch()}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  if (!texts.data) return <PrivatePageSkeleton label={t('legal.loading')} rows={6} />;

  return (
    <section className="mx-auto grid w-full max-w-3xl content-start gap-6 px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid gap-2">
        <Link to="/interno" className="justify-self-start py-1 text-sm underline underline-offset-4">
          {t('accounts.back')}
        </Link>
        <h1 className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">{t('legal.title')}</h1>
        <p className="text-muted-foreground">{t('legal.intro')}</p>
      </div>
      <ul className="grid gap-4">
        {texts.data.texts.map((text) => (
          <TextCard
            key={text.type}
            text={text}
            edit={edits[text.type] ?? null}
            setEdit={(edit) => setEdits((all) => ({ ...all, [text.type]: edit }))}
          />
        ))}
      </ul>
    </section>
  );
}
