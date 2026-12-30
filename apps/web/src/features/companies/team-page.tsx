// R2 T195: /negocios/:id/equipo. Quien administra ve correos, cambia papeles y retira; cualquiera puede salir,
// confirmándolo (FR-037 a FR-039). Debajo, las invitaciones (T215).
import { CompanyProblemCode, type Member } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { TeamInvitations } from '@/features/invitations/team-invitations';
import { Badge } from '@/components/ui/badge';
import { BackLink } from '@/components/ui/back-link';
import { useCompany, useMembers, useTeamAction, type TeamAction } from './api';

/** Pide confirmar antes de retirar o salir. El foco entra en la pregunta para que se lea. */
function Confirm({
  question,
  yes,
  busy,
  onYes,
  onNo,
}: {
  question: string;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const { t } = useTranslation('companies');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label={question}
      className="grid gap-3 rounded-md border border-destructive bg-destructive-soft p-3 outline-none"
    >
      <p className="text-sm font-medium break-words">{question}</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={busy} onClick={onYes}>
          {yes}
        </Button>
        <Button type="button" variant="outline" onClick={onNo}>
          {t('form.cancel')}
        </Button>
      </div>
    </div>
  );
}

export function TeamPage() {
  const { t } = useTranslation('companies');
  const { companyId = '' } = useParams();
  const navigate = useNavigate();
  const company = useCompany(companyId);
  const members = useMembers(companyId);
  const action = useTeamAction(companyId);
  /** El id de quien se va a retirar, `'leave'` o nada. */
  const [asking, setAsking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  /** El botón que abrió la pregunta, para devolverle el foco al cancelar. */
  const askedFrom = useRef<string | null>(null);
  const isAdmin = company.data?.myRole === 'ADMINISTRATOR';

  useEffect(() => {
    document.title = `${t('team.title')} · SpaceGlobal 360`;
  }, [t]);
  useEffect(() => {
    if (notice || failure) messageRef.current?.focus();
  }, [notice, failure]);

  const ask = (what: string) => {
    askedFrom.current = `ask-${what}`;
    setAsking(what);
  };
  const cancel = () => setAsking(null);
  useEffect(() => {
    if (asking || !askedFrom.current) return;
    document.getElementById(askedFrom.current)?.focus();
    askedFrom.current = null;
  }, [asking]);

  const nameOf = (member: Member) => member.name || t('team.unnamed');

  const run = async (request: TeamAction, done: string) => {
    setNotice(null);
    setFailure(null);
    askedFrom.current = null;
    try {
      await action.mutateAsync(request);
      setAsking(null);
      if (request.kind === 'leave') await navigate('/negocios', { replace: true });
      else setNotice(done);
    } catch (error) {
      setAsking(null);
      const code = (error as { code?: string }).code;
      setFailure(
        t(
          code === CompanyProblemCode.LAST_ADMINISTRATOR
            ? 'team.errors.lastAdministrator'
            : code === CompanyProblemCode.VERSION_CONFLICT
              ? 'team.errors.conflict'
              : code === CompanyProblemCode.ADMINISTRATOR
                ? 'team.errors.administrator'
              : code === CompanyProblemCode.FORBIDDEN_ROLE
                ? 'team.errors.forbidden'
                : 'team.errors.failed',
        ),
      );
    }
  };

  let body: React.ReactNode;
  if (members.isPending) {
    body = (
      <LoadingBlock label={t('team.loading')} className="grid gap-2 rounded-xl border bg-background p-4 sm:p-5">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-10 w-40" />
      </LoadingBlock>
    );
    // Con 404 ya no pertenezco: no se siguen mostrando los datos que quedaban en la pestaña.
  } else if (!members.data || members.error?.status === 404) {
    body = (
      <div className="grid justify-items-start gap-3">
        <p role="alert">{t(members.error?.status === 404 ? 'detail.notFound' : 'team.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void members.refetch()}>
          {t('list.retry')}
        </Button>
      </div>
    );
  } else {
    body = (
      <>
        <ul className="grid grid-cols-1 gap-3">
          {members.data.map((member) => {
            const titleId = `member-${member.id}`;
            const next = member.role === 'ADMINISTRATOR' ? 'MEMBER' : 'ADMINISTRATOR';
            return (
              <li
                key={member.id}
                aria-labelledby={titleId}
                className="grid grid-cols-1 gap-2 rounded-xl border bg-background p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id={titleId} className="text-lg font-semibold break-words">
                    {nameOf(member)}
                  </h2>
                  {member.isMe ? <span className="text-sm text-muted-foreground">{t('team.you')}</span> : null}
                  <Badge>
                    {t(`team.roles.${member.role}`)}
                  </Badge>
                </div>
                {isAdmin && member.email ? <p className="break-all">{member.email}</p> : null}
                {/* R4 (FR-020): quién puede reservar a nombre del negocio. */}
                {isAdmin && member.role === 'ADMINISTRATOR' ? (
                  <p className="text-sm text-muted-foreground">{t('team.canBookByRole')}</p>
                ) : null}
                {isAdmin && member.role === 'MEMBER' ? (
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      // Mientras se guarda, se ve lo que se acaba de marcar.
                      checked={
                        action.isPending && action.variables?.kind === 'booking' && action.variables.memberId === member.id
                          ? action.variables.canBook
                          : !!member.canBook
                      }
                      disabled={action.isPending}
                      aria-describedby={titleId}
                      className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      onChange={(event) =>
                        void run(
                          { kind: 'booking', memberId: member.id, canBook: event.target.checked },
                          t(event.target.checked ? 'team.allowed' : 'team.disallowed', { name: nameOf(member) }),
                        )
                      }
                    />
                    {t('team.canBook')}
                  </label>
                ) : null}
                {isAdmin && !member.isMe ? (
                  asking === member.id ? (
                    <Confirm
                      question={t('team.removeQuestion', { name: nameOf(member) })}
                      yes={t('team.removeYes')}
                      busy={action.isPending}
                      onNo={cancel}
                      onYes={() =>
                        void run({ kind: 'remove', memberId: member.id }, t('team.removed', { name: nameOf(member) }))
                      }
                    />
                  ) : (
                    <div className="flex flex-wrap gap-3 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.isPending}
                        aria-describedby={titleId}
                        onClick={() =>
                          void run(
                            { kind: 'role', memberId: member.id, change: { role: next, version: member.version } },
                            t(`team.changed.${next}`, { name: nameOf(member) }),
                          )
                        }
                      >
                        {t(`team.make.${next}`)}
                      </Button>
                      <Button
                        id={`ask-${member.id}`}
                        type="button"
                        variant="outline"
                        aria-describedby={titleId}
                        onClick={() => ask(member.id)}
                      >
                        {t('team.remove')}
                      </Button>
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
        {asking === 'leave' ? (
          <Confirm
            question={t('team.leaveQuestion', { business: company.data?.legalName ?? '' })}
            yes={t('team.leaveYes')}
            busy={action.isPending}
            onNo={cancel}
            onYes={() => void run({ kind: 'leave' }, '')}
          />
        ) : (
          <Button
            id="ask-leave"
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => ask('leave')}
          >
            {t('team.leave')}
          </Button>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="team-title" className="grid grid-cols-1 gap-6">
      <BackLink to={`/negocios/${companyId}`}>
        {t('establishments.back')}
      </BackLink>
      <div className="grid gap-1">
        <h1 id="team-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('team.title')}
        </h1>
        {company.data ? (
          <p className="text-muted-foreground break-words">{company.data.legalName}</p>
        ) : company.isPending ? (
          <Skeleton className="h-6 w-48" />
        ) : null}
      </div>
      {notice ? (
        <p ref={messageRef} tabIndex={-1} role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {notice}
        </p>
      ) : null}
      {failure && members.error?.status !== 404 ? (
        <p
          ref={messageRef}
          tabIndex={-1}
          role="alert"
          className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm"
        >
          {failure}
        </p>
      ) : null}
      {body}
      {isAdmin && members.data && members.error?.status !== 404 ? <TeamInvitations companyId={companyId} /> : null}
    </section>
  );
}
