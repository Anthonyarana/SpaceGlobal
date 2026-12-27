// R3 T411: qué se acepta y qué se guarda (FR-026, FR-032, FR-034). El tipo se reconoce por los bytes, no por lo que diga
// el navegador. La imagen se vuelve a crear en WebP: girada como la tomó la cámara, en sRGB y sin ningún dato oculto.
// El original no se guarda.
import { PHOTO_MAX_PIXELS, type PhotoSize } from '@spaceglobal/contracts';
import sharp from 'sharp';

// Poca memoria antes que velocidad (plan.md, "Memoria").
sharp.concurrency(1);
sharp.cache(false);

export const LOGO_SIZES = [
  { size: 'list', side: 96 },
  { size: 'page', side: 256 },
] as const satisfies ReadonlyArray<{ size: PhotoSize; side: number }>;

/** Fotos de un recurso: la de las listas y la de la página (plan.md, "Fotos"). */
export const RESOURCE_SIZES = [
  { size: 'list', side: 480 },
  { size: 'page', side: 1600 },
] as const satisfies ReadonlyArray<{ size: PhotoSize; side: number }>;

export interface PhotoImage {
  size: PhotoSize;
  data: Buffer;
  width: number;
  height: number;
}

export type PhotoProblem = 'TYPE' | 'DAMAGED' | 'PIXELS';

export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(problem);
  }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isJpgOrPng = (input: Buffer) =>
  (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) || input.subarray(0, PNG.length).equals(PNG);

/**
 * Una PNG entrelazada o una JPG progresiva (o con varias pasadas) se abre entera en memoria: con 25 megapíxeles pasa de
 * 300 MB (ADR 0011). Se admiten hasta lo que la web envía sin reducir.
 */
const WHOLE_IN_MEMORY_MAX_PIXELS = 2560 * 2560;

/** Una JPG cuya primera pasada no trae todos los canales necesita varias, aunque no diga que es progresiva. */
function severalScans(input: Buffer): boolean {
  let channels = 0;
  for (let at = 2; at + 4 < input.length && input[at] === 0xff; ) {
    const marker = input[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda) return (input[at + 4] ?? 0) < channels;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) channels = input[at + 9] ?? 0;
    at += 2 + input.readUInt16BE(at + 2);
  }
  return false;
}

/** Cada tamaño cabe en un cuadrado de `side`, sin deformar ni agrandar. */
export async function processImage(
  input: Buffer,
  sizes: ReadonlyArray<{ size: PhotoSize; side: number }>,
): Promise<PhotoImage[]> {
  if (!isJpgOrPng(input)) throw new PhotoError('TYPE');
  try {
    // Solo la cabecera: los píxeles se cuentan antes de abrir la imagen.
    const { width, height, isProgressive } = await sharp(input, { limitInputPixels: false }).metadata();
    const whole = isProgressive || (input[0] === 0xff && severalScans(input));
    if (width * height > (whole ? WHOLE_IN_MEMORY_MAX_PIXELS : PHOTO_MAX_PIXELS)) throw new PhotoError('PIXELS');
    const made: PhotoImage[] = [];
    // Una detrás de otra: nunca dos imágenes abiertas.
    for (const { size, side } of sizes) {
      const { data, info } = await sharp(input, { limitInputPixels: PHOTO_MAX_PIXELS, failOn: 'truncated' })
        .autoOrient()
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .toColourspace('srgb')
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      made.push({ size, data, width: info.width, height: info.height });
    }
    return made;
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError('DAMAGED');
  }
}
