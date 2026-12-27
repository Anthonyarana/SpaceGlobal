// R3: textos que se publican. Sin caracteres que no se ven (incluidos los que invierten el texto, y los "blancos" de
// braille y coreano, que no cuentan como espacio): sirven para dejar un texto vacío o hacer pasar una cosa por otra.
import { z } from 'zod';

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u034F\u115F\u1160\u2800\u3164\uFFA0]/u;
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
/** El texto tiene caracteres que no se ven, o ninguna letra ni número. El largo da el error propio de Zod. */
export const TEXT_CHARACTERS = 'TEXT_CHARACTERS';

export interface PublicTextOptions {
  min: number;
  max: number;
  /** El código de error, si no es el general. */
  error?: string;
  /**
   * Admite saltos de línea (descripciones). Lo que no se ve se quita en lugar de rechazarse: es común al pegar un texto
   * largo de otro programa, y nadie puede encontrarlo para corregirlo.
   */
  multiline?: boolean;
  /** Admite que no tenga ninguna letra ni número, como el piso "-" o un texto alternativo vacío. */
  symbolsOnly?: boolean;
}

export function publicText({ min, max, error = TEXT_CHARACTERS, multiline, symbolsOnly }: PublicTextOptions) {
  const clean = z
    .string()
    .min(min)
    .max(max)
    .refine((v) => symbolsOnly === true || LETTER_OR_NUMBER.test(v), { error });
  const tidy = multiline
    ? (v: string) =>
        v
          .normalize('NFC')
          .replace(/\r\n?/g, '\n')
          .replace(/\t/g, ' ')
          .split('\n')
          .map((line) => line.replace(new RegExp(INVISIBLE, 'gu'), ''))
          .join('\n')
          .trim()
    : (v: string) => v.normalize('NFC').trim().replace(/\s+/g, ' ');
  return z
    .string()
    .max(max * 2 + 40)
    .refine((v) => multiline === true || !INVISIBLE.test(v), { error })
    .transform(tidy)
    .pipe(clean);
}
