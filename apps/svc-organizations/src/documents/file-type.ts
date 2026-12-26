// R2B T326: el formato se reconoce por los primeros bytes y la estructura mínima; el nombre y el tipo que envía el
// navegador no cuentan (spec 003, FR-016). No es un visor: comprueba que el archivo esté entero y sea lo que dice.
import { crc32 } from 'node:zlib';
import type { DocumentFormat } from '@spaceglobal/contracts';

export type FileInspection = { ok: true; format: DocumentFormat } | { ok: false; problem: 'TYPE' | 'DAMAGED' };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_END = Buffer.from([0xff, 0xd9]);

function intactPdf(content: Buffer): boolean {
  const head = content.subarray(0, 16).toString('latin1');
  const tail = content.subarray(Math.max(0, content.length - 2048)).toString('latin1');
  return /^%PDF-[12]\.\d/.test(head) && tail.includes('%%EOF') && tail.includes('startxref') && content.includes(' obj');
}

/** Recorre los bloques hasta los datos de la imagen y exige su marca de final. */
function intactJpg(content: Buffer): boolean {
  let position = 2;
  let hasFrame = false;
  while (position + 4 <= content.length) {
    if (content[position] !== 0xff) return false;
    const marker = content[position + 1] as number;
    if (marker === 0xff) {
      position += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      position += 2;
      continue;
    }
    if (marker === 0xd9) return false;
    const length = content.readUInt16BE(position + 2);
    const next = position + 2 + length;
    if (length < 2 || next > content.length) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8 || content.readUInt16BE(position + 7) === 0) return false;
      hasFrame = true;
    }
    if (marker === 0xda) return hasFrame && content.indexOf(JPG_END, next) !== -1;
    position = next;
  }
  return false;
}

/** Cada bloque de un PNG trae su suma de comprobación. */
function intactPng(content: Buffer): boolean {
  let position = PNG_SIGNATURE.length;
  let first = true;
  let hasData = false;
  while (position + 12 <= content.length) {
    const length = content.readUInt32BE(position);
    const end = position + 12 + length;
    if (end > content.length) return false;
    const type = content.toString('latin1', position + 4, position + 8);
    if (crc32(content.subarray(position + 4, end - 4)) !== content.readUInt32BE(end - 4)) return false;
    if (first) {
      if (type !== 'IHDR' || length !== 13) return false;
      if (content.readUInt32BE(position + 8) === 0 || content.readUInt32BE(position + 12) === 0) return false;
      first = false;
    }
    if (type === 'IDAT') hasData = true;
    if (type === 'IEND') return hasData;
    position = end;
  }
  return false;
}

export function inspectFile(content: Buffer): FileInspection {
  const check = (format: DocumentFormat, intact: boolean): FileInspection =>
    intact ? { ok: true, format } : { ok: false, problem: 'DAMAGED' };
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return check('PDF', intactPdf(content));
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return check('JPG', intactJpg(content));
  if (content.subarray(0, 8).equals(PNG_SIGNATURE)) return check('PNG', intactPng(content));
  return { ok: false, problem: 'TYPE' };
}
