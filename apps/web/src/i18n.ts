import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import esAccount from './locales/es/account.json';
import esCatalog from './locales/es/catalog.json';
import esCommon from './locales/es/common.json';
import esCompanies from './locales/es/companies.json';
import esInvitations from './locales/es/invitations.json';
import esLocation from './locales/es/location.json';
import esStaff from './locales/es/staff.json';

// Los textos viven en archivos de idioma (constitución, principio VIII; FR-029). El primer idioma es el español.
export const defaultNS = 'common';
export const resources = { es: { catalog: esCatalog, common: esCommon, account: esAccount, location: esLocation, companies: esCompanies, invitations: esInvitations, staff: esStaff } } as const;

void i18n.use(initReactI18next).init({
  lng: 'es',
  fallbackLng: 'es',
  defaultNS,
  ns: ['catalog', 'common', 'account', 'location', 'companies', 'invitations', 'staff'],
  resources,
  interpolation: { escapeValue: false },
});

export default i18n;
