// R2 T178: /negocios/nuevo (historia 2, escenarios 3, 4, 8, 9 y 13).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useMe } from '@/features/account/api';
import { useRegisterCompany } from './api';
import { CompanyForm } from './company-form';

export function CompanyFormPage() {
  const { t } = useTranslation('companies');
  const navigate = useNavigate();
  const me = useMe();
  const registerCompany = useRegisterCompany();

  useEffect(() => {
    document.title = `${t('form.title')} · SpaceGlobal 360`;
  }, [t]);

  return (
    <section aria-labelledby="company-form-title" className="grid gap-6">
      <h1 id="company-form-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
        {t('form.title')}
      </h1>
      <CompanyForm
        labelledBy="company-form-title"
        country={me.data?.location?.country}
        submitLabel={t('form.submit')}
        onCancel={() => void navigate('/negocios')}
        onSubmit={async (input) => {
          const company = await registerCompany.mutateAsync(input);
          await navigate(`/negocios/${company.id}`, { replace: true });
        }}
      />
    </section>
  );
}
