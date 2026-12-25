// R2 T163: RUC por tipo declarado (FR-012, SC-004; historia 2, escenarios 5 a 7, 17 y 18). Números inventados.
import { describe, expect, it } from 'vitest';
import { companyInputSchema } from './company.js';
import { type TaxpayerType, taxIdProblem } from './tax-id.js';

describe('taxIdProblem', () => {
  it.each<[TaxpayerType, string]>([
    ['NATURAL_PERSON', '1700000001001'],
    ['NATURAL_PERSON', '1760000008001'],
    ['PUBLIC_ENTITY', '1760000000001'],
    ['PRIVATE_COMPANY', '1790000000001'],
    ['FOREIGNER_WITHOUT_ID_CARD', '0990000000001'],
    ['PRIVATE_COMPANY', ' 17-9000 0000-001 '],
  ])('%s acepta %s', (type, ruc) => {
    expect(taxIdProblem(type, ruc)).toBeNull();
  });

  it.each<[TaxpayerType, string, string]>([
    ['NATURAL_PERSON', '1712345670001', 'TAX_ID_CHECK_DIGIT'],
    ['NATURAL_PERSON', '1760000000001', 'TAX_ID_CHECK_DIGIT'],
    ['PRIVATE_COMPANY', '179000000001', 'TAX_ID_LENGTH'],
    ['PRIVATE_COMPANY', '179000000000A', 'TAX_ID_LENGTH'],
    ['PRIVATE_COMPANY', '2590000000001', 'TAX_ID_PROVINCE'],
    ['PRIVATE_COMPANY', '3090000000001', 'TAX_ID_PROVINCE'],
    ['PRIVATE_COMPANY', '9090000000001', 'TAX_ID_PROVINCE'],
    ['PRIVATE_COMPANY', '1760000000001', 'TAX_ID_TYPE_DIGIT'],
    ['PUBLIC_ENTITY', '1790000000001', 'TAX_ID_TYPE_DIGIT'],
    ['NATURAL_PERSON', '1790000000001', 'TAX_ID_TYPE_DIGIT'],
    ['PRIVATE_COMPANY', '1790000000002', 'TAX_ID_SUFFIX'],
  ])('%s rechaza %s con %s', (type, ruc, code) => {
    expect(taxIdProblem(type, ruc)).toBe(code);
  });

  it('el esquema del negocio señala el campo RUC con su motivo', () => {
    const result = companyInputSchema.safeParse({
      legalName: 'Eventos de Prueba',
      taxpayerType: 'NATURAL_PERSON',
      taxId: '1712345670001',
      location: { country: 'EC', division: '17', city: '1701' },
      address: 'Calle Inventada 123',
    });
    expect(result.error?.issues).toMatchObject([{ path: ['taxId'], params: { code: 'TAX_ID_CHECK_DIGIT' } }]);
  });
});
