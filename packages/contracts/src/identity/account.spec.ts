import { describe, expect, it } from 'vitest';
import { createAccountSchema, meSchema } from '../index.js';

const valid = {
  fullName: '  Ana Pérez ',
  email: ' Ana@Ejemplo.com ',
  password: 'caballo correcto batería grapa',
  location: { country: 'EC' },
  isAdult: true,
  termsDocumentId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  privacyDocumentId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f',
} as const;

const codesFor = (input: unknown) => {
  const r = createAccountSchema.safeParse(input);
  return r.success
    ? []
    : r.error.issues.map((i) => `${i.path.join('.') || '$'}:${(i as { params?: { code?: string } }).params?.code ?? i.code}`);
};

describe('createAccountSchema (T039)', () => {
  it('acepta un registro válido; recorta nombre y correo pero conserva las mayúsculas del correo', () => {
    const data = createAccountSchema.parse(valid);
    expect(data.fullName).toBe('Ana Pérez');
    expect(data.email).toBe('Ana@Ejemplo.com');
  });

  it('no recorta ni normaliza la contraseña', () => {
    const password = '  ñandú 🏖️ en la playa  ';
    expect(createAccountSchema.parse({ ...valid, password }).password).toBe(password);
  });

  it('mide la contraseña en caracteres: 11 se rechazan, 12 emojis se aceptan (FR-003)', () => {
    expect(codesFor({ ...valid, password: 'abcdefghijk' })).toEqual(['password:PASSWORD_TOO_SHORT']);
    expect(codesFor({ ...valid, password: '😀'.repeat(12) })).toEqual([]);
    expect(codesFor({ ...valid, password: '😀'.repeat(11) })).toEqual(['password:PASSWORD_TOO_SHORT']);
    expect(codesFor({ ...valid, password: 'a'.repeat(128) })).toEqual([]);
    expect(codesFor({ ...valid, password: 'a'.repeat(129) })).toEqual(['password:PASSWORD_TOO_LONG']);
  });

  it('exige declarar la mayoría de edad y los dos textos legales (FR-005, FR-006)', () => {
    expect(codesFor({ ...valid, isAdult: false })).toEqual(['isAdult:invalid_value']);
    const { termsDocumentId: _t, ...noTerms } = valid;
    expect(codesFor(noTerms)).toEqual(['termsDocumentId:invalid_type']);
  });

  it('no admite campos de más, como roles (FR-008)', () => {
    expect(codesFor({ ...valid, roles: ['ADMIN'] })).toEqual(['$:unrecognized_keys']);
  });

  it('valida teléfono E.164, idioma BCP 47 y zona horaria IANA', () => {
    expect(codesFor({ ...valid, phone: '+593991234567', locale: 'en-US', timeZone: 'Europe/Madrid' })).toEqual([]);
    expect(codesFor({ ...valid, phone: null })).toEqual([]);
    expect(codesFor({ ...valid, phone: '0991234567' })).toEqual(['phone:invalid_format']);
    expect(codesFor({ ...valid, locale: 'español' })).toEqual(['locale:INVALID_LOCALE']);
    expect(codesFor({ ...valid, timeZone: 'Marte/Olimpo' })).toEqual(['timeZone:INVALID_TIME_ZONE']);
  });

  it('el nombre tiene entre 2 y 200 caracteres', () => {
    expect(codesFor({ ...valid, fullName: ' A ' })).toHaveLength(1);
    expect(codesFor({ ...valid, fullName: 'Ñ'.repeat(200) })).toEqual([]);
    expect(codesFor({ ...valid, fullName: 'Ñ'.repeat(201) })).toHaveLength(1);
  });
});

describe('meSchema', () => {
  it('corresponde al contrato', () => {
    expect(
      meSchema.safeParse({
        id: valid.termsDocumentId,
        fullName: 'Ana Pérez',
        email: 'ana@ejemplo.com',
        emailConfirmed: false,
        phone: null,
        locale: 'es-EC',
        timeZone: 'America/Guayaquil',
        roles: ['CLIENTE'],
        version: 1,
        location: null,
        countryRequired: true,
      }).success,
    ).toBe(true);
  });
});
