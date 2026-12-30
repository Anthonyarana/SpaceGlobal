// R3 T407: nombre público del negocio (FR-030). Lo elige quien administra, también con el negocio pendiente desde R4
// (lo necesita para reservar); suspendido no se cambia, y los demás solo lo ven. Se guarda sobre la versión que se abrió: si otra persona lo cambió, se avisa y no se pisa.
import { CatalogProblemCode, profileSchema, PUBLIC_NAME_CHARACTERS, publicNameSchema } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { useProfile, useRename } from './api';

interface Draft {
  text: string;
  /** La versión que se abrió; después de un aviso de cambio, la que se mostró en el aviso. */
  version: number;
  /** El nombre que había en esa versión. */
  opened: string | null;
}

export function PublicNameCard({ companyId, canManage, suspended }: { companyId: string; canManage: boolean; suspended: boolean }) {
  const { t } = useTranslation('companies');
  const profile = useProfile(companyId);
  const rename = useRename(companyId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [invalid, setInvalid] = useState<'invalid' | 'invalidCharacters' | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Al guardar o fallar, el foco pasa al aviso: el formulario pudo desaparecer con el botón que lo tenía.
  useEffect(() => {
    if (saved || error) messageRef.current?.focus();
  }, [saved, error]);

  const problemText = (failure: ApiError) => {
    if (failure.status === 401) return t('publicName.problems.session');
    if (failure.code === CatalogProblemCode.VERSION_CONFLICT) {
      const current = profileSchema.safeParse(failure.problem?.current);
      return t('publicName.problems.conflict', { name: current.data?.publicName ?? '' });
    }
    if (failure.status === 403 || failure.status === 404) return t('publicName.problems.forbidden');
    return t('publicName.problems.unavailable');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setError(null);
    const name = publicNameSchema.safeParse(draft.text);
    if (!name.success) {
      const characters = name.error.issues.every((i) => i.message === PUBLIC_NAME_CHARACTERS);
      setInvalid(characters ? 'invalidCharacters' : 'invalid');
      return;
    }
    setInvalid(null);
    try {
      await rename.mutateAsync({ publicName: name.data, version: draft.version, opened: draft.opened });
      setDraft(null);
      setSaved(true);
    } catch (failure) {
      const apiError = failure as ApiError;
      const current = profileSchema.safeParse(apiError.problem?.current);
      // Lo escrito se conserva; guardar otra vez es sobre lo que ahora se muestra.
      if (current.success) setDraft((d) => (d ? { ...d, version: current.data.version, opened: current.data.publicName } : d));
      setError(problemText(apiError));
    }
  };

  const cancel = () => {
    setDraft(null);
    setError(null);
    titleRef.current?.focus();
  };

  const data = profile.data;
  return (
    <section aria-labelledby="public-name-title" className="grid gap-3 rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="public-name-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t('publicName.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('publicName.intro')}</p>
      <div ref={messageRef} tabIndex={-1} className="outline-none empty:hidden">
        {saved ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t('publicName.saved')}
          </p>
        ) : null}
        {error ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm break-words">
            {error}
          </div>
        ) : null}
      </div>
      {draft ? (
        <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-3">
          <TextField
            id="publicName"
            label={t('publicName.label')}
            hint={t('publicName.hint')}
            required
            autoFocus
            autoComplete="off"
            maxLength={200}
            value={draft.text}
            error={invalid ? t(`publicName.${invalid}`) : undefined}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={rename.isPending}>
              {t('publicName.save')}
            </Button>
            <Button type="button" variant="outline" onClick={cancel}>
              {t('publicName.cancel')}
            </Button>
          </div>
        </form>
      ) : profile.isPending ? (
        <LoadingBlock label={t('publicName.loading')}>
          <Skeleton className="h-6 w-2/3" />
        </LoadingBlock>
      ) : !data ? (
        <p role="alert">{t('publicName.unavailable')}</p>
      ) : (
        <>
          <p className="font-medium break-words">{data.publicName ?? t('publicName.none')}</p>
          {!canManage ? null : suspended ? (
            <p className="text-sm text-muted-foreground">{t('publicName.suspended')}</p>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start whitespace-normal"
              onClick={() => {
                setSaved(false);
                setError(null);
                setInvalid(null);
                setDraft({ text: data.publicName ?? '', version: data.version, opened: data.publicName });
              }}
            >
              {t(data.publicName === null ? 'publicName.choose' : 'publicName.change')}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
