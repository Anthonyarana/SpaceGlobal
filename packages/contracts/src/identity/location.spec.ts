// R2 T136: esquemas de ubicación (FR-005, FR-006).
import { describe, expect, it } from 'vitest';
import { createAccountSchema } from './account.js';
import { personLocationSchema, updateMyLocationSchema } from './location.js';

describe('personLocationSchema', () => {
  it.each([
    { country: 'EC' },
    { country: 'EC', division: null, city: null },
    { country: 'EC', division: '17' },
    { country: 'EC', division: '17', city: '1701' },
  ])('acepta %j', (value) => expect(personLocationSchema.safeParse(value).success).toBe(true));

  it.each([
    {},
    { country: '' },
    { country: 'ec' },
    { country: 'EC', city: '1701' },
    { country: 'EC', division: null, city: '1701' },
    { country: 'EC', otro: 1 },
  ])('rechaza %j', (value) => expect(personLocationSchema.safeParse(value).success).toBe(false));

  it('el registro exige la ubicación', () => {
    const result = createAccountSchema.safeParse({
      fullName: 'Ana Pérez',
      email: 'ana@ejemplo.com',
      password: 'caballo correcto batería grapa',
      isAdult: true,
      termsDocumentId: '1d7e9b2a-5c4f-4e3a-8b6d-0a1f2e3d4c01',
      privacyDocumentId: '7b0a3f43-34f1-4d6c-9a0e-2f9a3c1b5d01',
    });
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(['location']);
  });

  it('corregir la ubicación exige la versión', () => {
    expect(updateMyLocationSchema.safeParse({ location: { country: 'EC' } }).success).toBe(false);
  });
});
