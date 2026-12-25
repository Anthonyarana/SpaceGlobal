// R2 T170: RUC de Ecuador según el tipo de contribuyente que la persona declara (research.md §4; FR-012).
export const TAXPAYER_TYPES = ['NATURAL_PERSON', 'FOREIGNER_WITHOUT_ID_CARD', 'PRIVATE_COMPANY', 'PUBLIC_ENTITY'] as const;
export type TaxpayerType = (typeof TAXPAYER_TYPES)[number];

export type TaxIdProblem =
  | 'TAX_ID_LENGTH'
  | 'TAX_ID_PROVINCE'
  | 'TAX_ID_TYPE_DIGIT'
  | 'TAX_ID_SUFFIX'
  | 'TAX_ID_CHECK_DIGIT';

/** Se quitan espacios y guiones antes de validar y de calcular la huella. */
export const normalizeTaxId = (value: string): string => value.replace(/[\s-]/g, '');

/** Módulo 10 de la cédula: los 10 primeros dígitos. */
function validCardDigit(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const product = Number(digits[i]) * (i % 2 === 0 ? 2 : 1);
    sum += product > 9 ? product - 9 : product;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[9]);
}

/** El motivo por el que el RUC no vale para ese tipo, o `null` si su estructura es válida. */
export function taxIdProblem(type: TaxpayerType, value: string): TaxIdProblem | null {
  const ruc = normalizeTaxId(value);
  if (!/^\d{13}$/.test(ruc)) return 'TAX_ID_LENGTH';
  const province = Number(ruc.slice(0, 2));
  const natural = type === 'NATURAL_PERSON';
  // El 30 lo usan las cédulas de ecuatorianos inscritos en el exterior.
  if (!((province >= 1 && province <= 24) || (natural && province === 30))) return 'TAX_ID_PROVINCE';
  const third = Number(ruc[2]);
  const thirdOk = natural ? third <= 6 : third === (type === 'PUBLIC_ENTITY' ? 6 : 9);
  if (!thirdOk) return 'TAX_ID_TYPE_DIGIT';
  if (!ruc.endsWith('001')) return 'TAX_ID_SUFFIX';
  if (natural && !validCardDigit(ruc)) return 'TAX_ID_CHECK_DIGIT';
  return null;
}
