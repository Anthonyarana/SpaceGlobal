// R3 T424 (FR-004): las unidades de un equipo o mobiliario, por páginas, con su código. Quien administra puede
// cambiarlo; si no se puede guardar, se dice por qué y lo escrito sigue ahí.
import {
  CatalogProblemCode,
  type InventoryUnit,
  type Resource,
  unitCodeSchema,
  unitSchema,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { resourceProblem } from './resource-problem';
import { useRenameUnit, useUnits } from './resources-api';

interface Editing {
  id: string;
  /** El código que se veía; si otra persona lo cambia, pasa a ser el nuevo después de avisar. */
  previous: string;
  code: string;
  error: string | null;
}

export function UnitsSection({
  companyId,
  resource,
  canEdit,
}: {
  companyId: string;
  resource: Resource;
  canEdit: boolean;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources.units' });
  const { t: tr } = useTranslation('companies', { keyPrefix: 'resources' });
  const [page, setPage] = useState(1);
  const query = useUnits(companyId, resource.id, page);
  const rename = useRenameUnit(companyId, resource.id);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  /** La unidad cuyo botón recupera el foco al cerrar su edición. */
  const returnTo = useRef<string | null>(null);
  const open = editing?.id;

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (returnTo.current) {
      buttons.current.get(returnTo.current)?.focus();
      returnTo.current = null;
    }
  }, [open]);
  // Tras un fallo, de vuelta al campo para corregirlo.
  const failure = editing?.error;
  useEffect(() => {
    if (failure && !busy) inputRef.current?.focus();
  }, [failure, busy]);

  const close = () => {
    returnTo.current = editing?.id ?? null;
    setEditing(null);
  };
  const go = (to: number) => {
    setEditing(null);
    setSaved(false);
    setPage(to);
    titleRef.current?.focus();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setSaved(false);
    const parsed = unitCodeSchema.safeParse(editing.code);
    if (!parsed.success) {
      setEditing({ ...editing, error: t('errors.invalid') });
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setEditing({ ...editing, error: null });
    try {
      await rename(editing.id, { code: parsed.data, previousCode: editing.previous });
      setSaved(true);
      close();
    } catch (error) {
      const apiError = error as ApiError;
      const current = unitSchema.safeParse(apiError.problem?.current);
      if (apiError.code === CatalogProblemCode.CODE_TAKEN) {
        setEditing({ ...editing, error: t('errors.taken') });
      } else if (apiError.code === CatalogProblemCode.UNIT_NOT_AVAILABLE) {
        setEditing({ ...editing, error: t('errors.removed') });
      } else if (apiError.code === CatalogProblemCode.VERSION_CONFLICT && current.success) {
        const now = current.data.code;
        setEditing({ ...editing, previous: now, error: t('errors.changed', { code: now }) });
      } else {
        setEditing({ ...editing, error: tr(`problems.${resourceProblem(apiError)}`) });
      }
    } finally {
      setBusy(false);
    }
  };

  const row = (unit: InventoryUnit) => {
    const elsewhere = unit.establishmentName && unit.establishmentId !== resource.establishment?.id;
    return (
      <li key={unit.id} className="grid min-w-0 gap-2 border-b py-2 last:border-b-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{unit.code}</span>
          {elsewhere ? (
            <span className="text-sm text-muted-foreground">{t('elsewhere', { name: unit.establishmentName })}</span>
          ) : null}
          {canEdit && editing?.id !== unit.id ? (
            <Button
              type="button"
              variant="outline"
              ref={(node) => {
                if (node) buttons.current.set(unit.id, node);
                else buttons.current.delete(unit.id);
              }}
              aria-label={t('changeLabel', { code: unit.code })}
              disabled={busy}
              onClick={() => {
                setSaved(false);
                setEditing({ id: unit.id, previous: unit.code, code: unit.code, error: null });
              }}
            >
              {t('change')}
            </Button>
          ) : null}
        </div>
        {editing?.id === unit.id ? (
          <form noValidate onSubmit={(e) => void submit(e)} className="grid gap-2">
            <label htmlFor="unit-code" className="text-[15px] font-semibold">
              {t('newCode', { code: editing.previous })}
            </label>
            <input
              ref={inputRef}
              id="unit-code"
              value={editing.code}
              autoComplete="off"
              aria-invalid={editing.error ? true : undefined}
              aria-describedby={editing.error ? 'unit-code-error' : undefined}
              onChange={(e) => setEditing({ ...editing, code: e.target.value })}
              className="h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base aria-invalid:border-destructive"
            />
            {editing.error ? (
              <p id="unit-code-error" role="alert" className="text-sm font-medium text-destructive">
                {editing.error}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {t('save')}
              </Button>
              <Button type="button" variant="outline" onClick={close}>
                {tr('cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </li>
    );
  };

  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // Una salida pudo dejar vacía la página que se veía.
  if (data && !query.isPlaceholderData && page > pages) setPage(pages);
  return (
    <section aria-labelledby="units-title" className="grid gap-3 rounded-xl border bg-background p-4 sm:p-6">
      <h2 id="units-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('intro')}</p>
      {saved ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t('saved')}
        </p>
      ) : null}
      {data ? (
        <>
          <ul>{data.items.map(row)}</ul>
          {pages > 1 ? (
            <nav aria-label={t('title')} className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" disabled={page <= 1} onClick={() => go(page - 1)}>
                {t('previous')}
              </Button>
              <p className="text-sm">{t('page', { page, pages })}</p>
              <Button type="button" variant="outline" disabled={page >= pages} onClick={() => go(page + 1)}>
                {t('next')}
              </Button>
            </nav>
          ) : null}
        </>
      ) : query.isError ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert">{tr('unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {tr('retry')}
          </Button>
        </div>
      ) : (
        <LoadingBlock label={t('loading')}>
          <SkeletonRows rows={4} />
        </LoadingBlock>
      )}
    </section>
  );
}
