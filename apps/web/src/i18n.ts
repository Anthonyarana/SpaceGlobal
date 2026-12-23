import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import esCommon from './locales/es/common.json';

// Los textos viven en archivos de idioma (constitución, principio VIII; FR-029). El primer idioma es el español.
export const defaultNS = 'common';
export const resources = { es: { common: esCommon } } as const;

void i18n.use(initReactI18next).init({
  lng: 'es',
  fallbackLng: 'es',
  defaultNS,
  resources,
  interpolation: { escapeValue: false },
});

export default i18n;
