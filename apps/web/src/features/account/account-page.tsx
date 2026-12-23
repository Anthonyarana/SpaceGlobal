// T049: pantalla /cuenta, solo de lectura (historia 1; FR-018). La corrección de datos llega con la historia 4
// y la redirección a /entrar sin sesión, con la historia 2 (T057).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useMe } from './api';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b py-3 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words sm:col-span-2">{children}</dd>
    </div>
  );
}

export function AccountPage() {
  const { t, i18n } = useTranslation('account');
  const me = useMe();

  useEffect(() => {
    document.title = `${t('account.title')} · SpaceGlobal 360`;
  }, [t]);

  const languageName = (tag: string) => {
    try {
      return new Intl.DisplayNames([i18n.language], { type: 'language' }).of(tag) ?? tag;
    } catch {
      return tag;
    }
  };

  let body: React.ReactNode;
  if (me.isPending) {
    body = <p role="status">{t('account.loading')}</p>;
  } else if (me.isError) {
    body =
      me.error.status === 401 ? (
        <div className="grid gap-2">
          <p>{t('account.needSession')}</p>
          <p>
            <Link to="/registro" className="font-medium underline underline-offset-4">
              {t('account.createAccount')}
            </Link>
          </p>
        </div>
      ) : (
        <p role="alert">{t('account.unavailable')}</p>
      );
  } else {
    const data = me.data;
    body = (
      <dl>
        <Row label={t('account.fullName')}>{data.fullName}</Row>
        <Row label={t('account.email')}>
          <span className="mr-2">{data.email}</span>
          <span className="inline-block rounded-full border px-2 py-0.5 text-xs font-medium">
            {data.emailConfirmed ? t('account.emailConfirmed') : t('account.emailUnconfirmed')}
          </span>
        </Row>
        <Row label={t('account.phone')}>{data.phone ?? t('account.noPhone')}</Row>
        <Row label={t('account.locale')}>
          {languageName(data.locale)} <span className="text-muted-foreground">({data.locale})</span>
        </Row>
        <Row label={t('account.timeZone')}>{data.timeZone}</Row>
        <Row label={t('account.roles')}>
          {data.roles.map((r) => t(`account.role.${r}`, { defaultValue: r })).join(', ')}
        </Row>
      </dl>
    );
  }

  return (
    <section aria-labelledby="account-title" className="mx-auto grid max-w-xl gap-4">
      <h1 id="account-title" className="text-2xl font-bold">
        {t('account.title')}
      </h1>
      {body}
    </section>
  );
}
