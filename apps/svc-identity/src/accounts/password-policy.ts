// T040: política de contraseñas (FR-003, FR-004; research.md §4; OWASP ASVS 6.2.1, 6.2.4, 6.2.9).
// - Entre 12 y 128 caracteres; sin reglas de composición (no se exigen mayúsculas, números ni símbolos).
// - Se rechazan las contraseñas comunes de la lista local y las que contienen el nombre de la plataforma.
// La normalización sirve solo para comparar: la contraseña se guarda exactamente como se escribió.
import {
  characterCount,
  FieldCode,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@spaceglobal/contracts';
import { COMMON_PASSWORDS } from './common-passwords.data.js';

export type PasswordIssue =
  | typeof FieldCode.PASSWORD_TOO_SHORT
  | typeof FieldCode.PASSWORD_TOO_LONG
  | typeof FieldCode.PASSWORD_TOO_COMMON
  | typeof FieldCode.PASSWORD_CONTAINS_PLATFORM_NAME;

const COMMON = new Set(COMMON_PASSWORDS);
const PLATFORM_NAME = 'spaceglobal';

// Sustituciones habituales de letras por números o símbolos.
const LOOKALIKES: Record<string, string> = {
  '0': 'o',
  '1': 'l',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '6': 'g',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'l',
};

/** Minúsculas, sin tildes, con sustituciones deshechas y solo letras y números. */
export function normalizeForComparison(password: string): string {
  return password
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[0-9@$!|]/g, (c) => LOOKALIKES[c] ?? c)
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Devuelve los problemas de la contraseña, o una lista vacía si cumple la política. */
export function checkPassword(password: string): PasswordIssue[] {
  const length = characterCount(password);
  if (length < PASSWORD_MIN_LENGTH) return [FieldCode.PASSWORD_TOO_SHORT];
  if (length > PASSWORD_MAX_LENGTH) return [FieldCode.PASSWORD_TOO_LONG];
  if (normalizeForComparison(password).includes(PLATFORM_NAME)) return [FieldCode.PASSWORD_CONTAINS_PLATFORM_NAME];
  if (COMMON.has(password.toLowerCase()) || COMMON.has(password.trim().toLowerCase())) {
    return [FieldCode.PASSWORD_TOO_COMMON];
  }
  return [];
}
