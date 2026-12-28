// R3 T413: logo del negocio en su página (FR-034). Lo pone o lo quita quien administra un negocio verificado, sobre la
// versión que se abrió. Si algo falla o vence la sesión, la foto elegida sigue ahí.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Initials } from '@/components/ui/initials';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { logoUrl, useLogo, useProfile } from './api';
import { loadPhoto, PhotoFileError, type PreparedPhoto } from './photo';

/** Lo elegido, y la versión y el logo que había al elegirlo. */
type Draft = { version: number; opened: string | null } & ({ kind: 'photo'; photo: PreparedPhoto } | { kind: 'remove' });

const PREVIEW_SIDE = 192;

function Preview({ source, label }: { source: PreparedPhoto['preview']; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(source.width, source.height)) || 1;
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  }, [source]);
  return <canvas ref={ref} role="img" aria-label={label} className="max-w-full rounded-lg border" />;
}

export function LogoCard({
  companyId,
  name,
  canManage,
  verified,
}: {
  companyId: string;
  /** La razón social; se usa mientras no haya nombre público. */
  name: string;
  canManage: boolean;
  verified: boolean;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'logo' });
  const profile = useProfile(companyId);
  const logo = useLogo(companyId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [done, setDone] = useState<'saved' | 'removed' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  // Al guardar o fallar, el foco pasa al aviso: el botón que lo tenía pudo desaparecer.
  useEffect(() => {
    if (done || error) messageRef.current?.focus();
  }, [done, error]);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const asking = draft?.kind;
  // Lo mismo al elegir una foto o pedir quitarla: el control que tenía el foco se reemplaza por las preguntas.
  useEffect(() => {
    if (asking) panelRef.current?.focus();
  }, [asking]);

  const problemKey = (failure: ApiError, kind: Draft['kind']) => {
    if (failure.status === 401) return 'session';
    if (failure.status === 403) return 'forbidden';
    if (failure.status === 409) return kind === 'photo' ? 'conflict' : 'removeConflict';
    if (failure.status === 413) return 'tooLarge';
    if (failure.status === 415) return 'type';
    if (failure.status === 422) return 'damaged';
    if (failure.status === 503 && failure.code !== 'SERVICE_UNAVAILABLE') return 'busy';
    return 'other';
  };

  const clear = () => {
    setDone(null);
    setError(null);
  };

  const cancel = () => {
    setDraft(null);
    setError(null);
    titleRef.current?.focus();
  };

  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    // Se vacía para que elegir otra vez el mismo archivo también avise.
    input.value = '';
    const opened = profile.data;
    if (!file || !opened) return;
    clear();
    setPreparing(true);
    try {
      setDraft({ kind: 'photo', photo: await loadPhoto(file), version: opened.version, opened: opened.logoId });
    } catch (failure) {
      setError(t(`problems.${failure instanceof PhotoFileError ? failure.problem : 'unreadable'}`));
    } finally {
      setPreparing(false);
    }
  };

  const confirm = async (chosen: Draft) => {
    clear();
    try {
      await logo.mutateAsync({
        photo: chosen.kind === 'photo' ? chosen.photo.upload : null,
        version: chosen.version,
        opened: chosen.opened,
      });
      setDraft(null);
      setDone(chosen.kind === 'photo' ? 'saved' : 'removed');
    } catch (failure) {
      const apiError = failure as ApiError;
      setError(t(`problems.${problemKey(apiError, chosen.kind)}`));
      if (apiError.status === 409) {
        // La foto sigue elegida; guardar otra vez usa la versión nueva. Quitar se vuelve a pedir.
        const latest = (await profile.refetch()).data;
        setDraft(chosen.kind === 'photo' && latest ? { ...chosen, version: latest.version, opened: latest.logoId } : null);
      }
    }
  };

  const data = profile.data;
  const label = t('alt', { name: data?.publicName ?? name });
  return (
    <section aria-labelledby="logo-title" className="grid gap-3 rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="logo-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('intro')}</p>
      <div ref={messageRef} tabIndex={-1} className="outline-none empty:hidden">
        {done ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t(done)}
          </p>
        ) : null}
        {error ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm break-words">
            {error}
          </div>
        ) : null}
      </div>
      {profile.isPending ? (
        <LoadingBlock label={t('loading')}>
          <Skeleton className="size-24 rounded-full" />
        </LoadingBlock>
      ) : !data ? (
        <p role="alert">{t('unavailable')}</p>
      ) : (
        <>
          {data.logoId ? (
            <img src={logoUrl(companyId, data.logoId)} alt={label} className="size-24 rounded-lg border object-contain" />
          ) : (
            <Initials name={data.publicName ?? name} />
          )}
          {!canManage ? null : !verified ? (
            <p className="text-sm text-muted-foreground">{t('unverified')}</p>
          ) : draft?.kind === 'photo' ? (
            <div ref={panelRef} tabIndex={-1} role="group" aria-label={t('preview')} className="grid gap-3 outline-none">
              <Preview source={draft.photo.preview} label={t('preview')} />
              <div className="flex flex-wrap gap-3">
                <Button type="button" disabled={logo.isPending} onClick={() => void confirm(draft)}>
                  {logo.isPending ? t('saving') : t('save')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={logo.isPending}
                  onClick={cancel}
                >
                  {t('cancel')}
                </Button>
              </div>
            </div>
          ) : draft?.kind === 'remove' ? (
            <div ref={panelRef} tabIndex={-1} role="group" aria-labelledby="logo-remove" className="grid gap-3 outline-none">
              <p id="logo-remove" className="text-sm font-medium">
                {t('removeQuestion')}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button type="button" disabled={logo.isPending} onClick={() => void confirm(draft)}>
                  {t('removeConfirm')}
                </Button>
                <Button type="button" variant="outline" disabled={logo.isPending} onClick={cancel}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-2">
                <label htmlFor="logo-file" className="text-[15px] font-semibold">
                  {data.logoId ? t('change') : t('choose')}
                </label>
                <input
                  id="logo-file"
                  type="file"
                  accept="image/jpeg,image/png"
                  aria-describedby="logo-hint"
                  disabled={preparing}
                  className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:font-medium"
                  onChange={(event) => void choose(event.currentTarget)}
                />
                <p id="logo-hint" className="text-sm text-muted-foreground">
                  {t('hint')}
                </p>
                {preparing ? <p role="status">{t('preparing')}</p> : null}
              </div>
              {data.logoId ? (
                <Button
                  type="button"
                  variant="outline"
                  className="justify-self-start"
                  onClick={() => {
                    clear();
                    setDraft({ kind: 'remove', version: data.version, opened: data.logoId });
                  }}
                >
                  {t('remove')}
                </Button>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
