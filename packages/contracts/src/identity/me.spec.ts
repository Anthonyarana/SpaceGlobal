import { describe, expect, it } from 'vitest';
import { changeEmailSchema, changePasswordSchema, consentSchema, updateMeSchema } from '../index.js';

const paths = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[] }> } }) =>
  r.success ? [] : (r.error?.issues ?? []).map((i) => i.path.map(String).join('.') || '$');

describe('updateMeSchema (T066)', () => {
  it('acepta un solo campo con la versión y recorta el nombre', () => {
    expect(updateMeSchema.parse({ fullName: '  Ana  ', version: 3 })).toEqual({ fullName: 'Ana', version: 3 });
  });

  it('phone: null quita el teléfono', () => {
    expect(updateMeSchema.parse({ phone: null, version: 1 })).toEqual({ phone: null, version: 1 });
  });

  it.each([
    [{ fullName: 'Ana' }, 'version'],
    [{ version: 1 }, '$'],
    [{ version: 0, fullName: 'Ana' }, 'version'],
    [{ email: 'otro@ejemplo.com', version: 1 }, '$'],
    [{ id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e', fullName: 'Ana', version: 1 }, '$'],
    [{ locale: 'no válido', version: 1 }, 'locale'],
    [{ timeZone: 'Marte/Olimpo', version: 1 }, 'timeZone'],
  ])('rechaza %j en %s', (input, field) => {
    expect(paths(updateMeSchema.safeParse(input))).toContain(field);
  });
});

describe('changeEmailSchema y changePasswordSchema (T066)', () => {
  it('el correo se recorta y la contraseña actual se conserva tal cual', () => {
    expect(changeEmailSchema.parse({ newEmail: ' Ana@Ejemplo.com ', currentPassword: '  x  ' })).toEqual({
      newEmail: 'Ana@Ejemplo.com',
      currentPassword: '  x  ',
    });
  });

  it('la contraseña nueva sigue la política; la actual solo no puede estar vacía', () => {
    expect(paths(changePasswordSchema.safeParse({ currentPassword: 'corta', newPassword: 'corta123' }))).toEqual([
      'newPassword',
    ]);
    expect(paths(changePasswordSchema.safeParse({ currentPassword: '', newPassword: 'una frase larga y nueva' }))).toEqual([
      'currentPassword',
    ]);
  });
});

describe('consentSchema (T066)', () => {
  it('acepta un consentimiento con fecha ISO', () => {
    expect(
      consentSchema.safeParse({
        type: 'TERMS',
        action: 'ACCEPTED',
        documentId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
        documentVersion: '0.2',
        occurredAt: '2026-12-23T22:10:00.000Z',
      }).success,
    ).toBe(true);
  });
});
