import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import esAccount from './locales/es/account.json';
import esCommon from './locales/es/common.json';
import esLocation from './locales/es/location.json';

// Los textos viven en archivos de idioma (constitución, principio VIII; FR-029). El primer idioma es el español.
export const defaultNS = 'common';
export const resources = { es: { common: esCommon, account: esAccount, location: esLocation } } as const;

void i18n.use(initReactI18next).init({
  lng: 'es',
  fallbackLng: 'es',
  defaultNS,
  ns: ['common', 'account', 'location'],
  resources,
  interpolation: { escapeValue: false },
});

export default i18n;
