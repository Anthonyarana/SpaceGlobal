// R2 T215: invitaciones dentro de "Equipo" (FR-017, FR-020). Solo la ve quien administra. El enlace se muestra una
// vez, para copiarlo; no se guarda en el navegador.
import { CompanyProblemCode, type CompanyRole, type Invitation } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { Badge } from '@/components/ui/badge';
import { useCancelInvitation, useCreateInvitation, useInvitations } from './api';

export function TeamInvitations({ companyId }: { companyId: string }) {
  const { t, i18n } = useTranslation('invitations');
  const me = useMe();
  const list = useInvitations(companyId);
  const create = useCreateInvitation(companyId);
  const cancel = useCancelInvitation(companyId);
  const [role, setRole] = useState<CompanyRole>('MEMBER');
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  /** La invitación cuya pregunta se abrió, para devolver el foco a su botón al dejarla. */
  const askedFrom = useRef<string | null>(null);

  useEffect(() => {
    if (link) linkRef.current?.focus();
  }, [link]);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);
  useEffect(() => {
    if (asking || !askedFrom.current) return;
    document.getElementById(`cancel-${askedFrom.current}`)?.focus();
    askedFrom.current = null;
  }, [asking]);

  const date = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(me.data?.timeZone ? { timeZone: me.data.timeZone } : {}),
    }).format(new Date(value));

  const onCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage(null);
    setLink(null);
    setCopied(false);
    try {
      const created = await create.mutateAsync({ role });
      setLink({ id: created.id, url: created.link });
    } catch {
      setMessage({ error: true, text: t('team.createFailed') });
    }
  };

  const onCopy = async () => {
    linkRef.current?.select();
    try {
      await navigator.clipboard.writeText(link?.url ?? '');
      setCopied(true);
    } catch {
      // Queda seleccionado para copiarlo a mano.
    }
  };

  const onCancel = async (id: string) => {
    setMessage(null);
    // El foco va al mensaje, no al botón.
    askedFrom.current = null;
    try {
      await cancel.mutateAsync(id);
      // Solo se quita el enlace a la vista si es el que se canceló: el otro no se podría volver a mostrar.
      setLink((current) => (current?.id === id ? null : current));
      setMessage({ error: false, text: t('team.cancelled') });
    } catch (error) {
      const notPending = (error as { code?: string }).code === CompanyProblemCode.INVITATION_NOT_PENDING;
      setMessage({ error: true, text: t(notPending ? 'team.notPending' : 'team.cancelFailed') });
    }
    setAsking(null);
  };

  const who = (invitation: Invitation) => invitation.createdByName || t('page.someone');

  return (
    <section aria-labelledby="invitations-title" className="grid grid-cols-1 gap-3 border-t pt-6">
      <h2 id="invitations-title" className="text-2xl font-bold tracking-tight">
        {t('team.title')}
      </h2>
      <form
        onSubmit={(event) => void onCreate(event)}
        className="grid grid-cols-1 gap-3 rounded-xl border bg-background p-4 sm:p-5"
      >
        <p className="text-sm text-muted-foreground">{t('team.intro')}</p>
        <div className="grid gap-1.5">
          <label htmlFor="invitation-role" className="text-[15px] font-semibold">
            {t('team.role')}
          </label>
          <select
            id="invitation-role"
            value={role}
            onChange={(event) => setRole(event.target.value as CompanyRole)}
            className="h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="MEMBER">{t('team.roles.MEMBER')}</option>
            <option value="ADMINISTRATOR">{t('team.roles.ADMINISTRATOR')}</option>
          </select>
        </div>
        <Button type="submit" className="justify-self-start" disabled={create.isPending}>
          {create.isPending ? t('team.creating') : t('team.create')}
        </Button>
        {link ? (
          <div className="grid gap-2 rounded-lg bg-soft p-3">
            <label htmlFor="invitation-link" className="text-[15px] font-semibold">
              {t('team.link')}
            </label>
            <input
              id="invitation-link"
              ref={linkRef}
              readOnly
              value={link.url}
              onFocus={(event) => event.target.select()}
              aria-describedby="invitation-link-help"
              className="h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <p id="invitation-link-help" className="text-sm">
              {t('team.linkHelp')}
            </p>
            <Button type="button" variant="outline" className="justify-self-start" onClick={() => void onCopy()}>
              {t('team.copy')}
            </Button>
            <p role="status" className="text-sm font-medium empty:hidden">
              {copied ? t('team.copied') : ''}
            </p>
          </div>
        ) : null}
      </form>
      {message ? (
        <p
          ref={messageRef}
          tabIndex={-1}
          role={message.error ? 'alert' : 'status'}
          className={
            message.error
              ? 'rounded-md border border-destructive bg-destructive-soft p-3 text-sm'
              : 'rounded-md bg-soft p-3 text-sm font-medium'
          }
        >
          {message.text}
        </p>
      ) : null}
      {list.data ? (
        list.data.length === 0 ? (
          <p className="text-muted-foreground">{t('team.empty')}</p>
        ) : (
          <ul aria-label={t('team.list')} className="grid grid-cols-1 gap-3">
            {list.data.map((invitation) => {
              const titleId = `invitation-${invitation.id}`;
              return (
                <li
                  key={invitation.id}
                  aria-labelledby={titleId}
                  className="grid grid-cols-1 gap-2 rounded-xl border bg-background p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={titleId} className="font-semibold">
                      {t(`team.roles.${invitation.role}`)}
                    </h3>
                    <Badge tone={invitation.status === 'PENDING' ? 'wait' : 'neutral'}>
                      {t(`team.status.${invitation.status}`)}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground break-words">
                    {t('team.createdBy', { name: who(invitation), date: date(invitation.createdAt) })}
                  </p>
                  {invitation.status === 'ACCEPTED' ? (
                    <p className="text-sm break-words">
                      {t('team.acceptedBy', { name: invitation.acceptedByName || t('page.someone') })}
                    </p>
                  ) : null}
                  {invitation.status === 'PENDING' ? (
                    <>
                      <p className="text-sm">{t('team.expires', { date: date(invitation.expiresAt) })}</p>
                      {asking === invitation.id ? (
                        <div role="group" aria-label={t('team.cancelQuestion')} className="grid gap-3">
                          <p className="text-sm font-medium">{t('team.cancelQuestion')}</p>
                          <div className="flex flex-wrap gap-3">
                            <Button
                              type="button"
                              disabled={cancel.isPending}
                              onClick={() => void onCancel(invitation.id)}
                            >
                              {t('team.cancelYes')}
                            </Button>
                            <Button type="button" variant="outline" autoFocus onClick={() => setAsking(null)}>
                              {t('team.keep')}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          id={`cancel-${invitation.id}`}
                          type="button"
                          variant="outline"
                          className="justify-self-start"
                          aria-describedby={titleId}
                          onClick={() => {
                            askedFrom.current = invitation.id;
                            setAsking(invitation.id);
                          }}
                        >
                          {t('team.cancel')}
                        </Button>
                      )}
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : list.isError ? (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{t('team.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void list.refetch()}>
            {t('page.retry')}
          </Button>
        </div>
      ) : (
        <LoadingBlock label={t('team.loading')} className="grid gap-2 rounded-xl border bg-background p-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-56" />
        </LoadingBlock>
      )}
    </section>
  );
}
