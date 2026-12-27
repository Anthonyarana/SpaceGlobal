// R3 T410: qué se acepta y qué sale (FR-026, FR-032, FR-034). Las imágenes se generan aquí: no hay fotos de nadie.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { LOGO_SIZES, PhotoError, processImage } from './image.js';

const canvas = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 14, g: 90, b: 110 } } });
const jpg = (width = 600, height = 400) => canvas(width, height).jpeg().toBuffer();
const png = (width = 600, height = 400) => canvas(width, height).png().toBuffer();
const problem = (input: Buffer) => processImage(input, LOGO_SIZES).then(
  () => 'aceptada',
  (error: unknown) => (error instanceof PhotoError ? error.problem : 'otro error'),
);

describe('procesar una imagen', () => {
  it('crea dos tamaños en WebP sin agrandar ni deformar', async () => {
    const made = await processImage(await jpg(), LOGO_SIZES);
    expect(made.map((m) => m.size)).toEqual(['list', 'page']);
    const [list, page] = await Promise.all(made.map((m) => sharp(m.data).metadata()));
    expect([list?.format, list?.width, list?.height]).toEqual(['webp', 96, 64]);
    expect([page?.format, page?.width, page?.height]).toEqual(['webp', 256, 171]);
    const small = await processImage(await png(50, 40), LOGO_SIZES);
    expect((await sharp(small[1]?.data).metadata()).width).toBe(50);
  });

  it('quita la ubicación y los demás datos ocultos', async () => {
    const input = await canvas(600, 400)
      .jpeg()
      .withExif({ IFD0: { Artist: 'PERSONA-INVENTADA', Model: 'CAMARA-INVENTADA' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '1/1 1/1 1/1' } })
      .toBuffer();
    expect(input.includes('PERSONA-INVENTADA')).toBe(true);
    for (const { data } of await processImage(input, LOGO_SIZES)) {
      const out = await sharp(data).metadata();
      expect([out.exif, out.xmp, out.iptc, out.icc]).toEqual([undefined, undefined, undefined, undefined]);
      expect(data.includes('INVENTAD')).toBe(false);
    }
  });

  it('gira según la cámara y entrega sRGB', async () => {
    const turned = await canvas(600, 300).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const [, page] = await processImage(turned, LOGO_SIZES);
    const out = await sharp(page?.data).metadata();
    expect([out.width, out.height, out.orientation]).toEqual([128, 256, undefined]);
    const cmyk = await canvas(300, 300).toColourspace('cmyk').jpeg().toBuffer();
    const [list] = await processImage(cmyk, LOGO_SIZES);
    expect((await sharp(list?.data).metadata()).space).toBe('srgb');
  });

  it('reconoce el tipo por sus bytes: solo JPG y PNG', async () => {
    for (const input of [
      await canvas(10, 10).webp().toBuffer(),
      await canvas(10, 10).gif().toBuffer(),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
      Buffer.from('%PDF-1.7\n'),
      Buffer.from('foto.jpg'),
      Buffer.alloc(0),
    ]) {
      expect(await problem(input)).toBe('TYPE');
    }
  });

  it('rechaza una imagen cortada o dañada', async () => {
    const whole = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg().toBuffer();
    expect(await problem(whole.subarray(0, whole.length / 2))).toBe('DAMAGED');
    const image = await png();
    expect(await problem(image.subarray(0, image.length - 40))).toBe('DAMAGED');
    expect(await problem(Buffer.concat([image.subarray(0, 8), Buffer.alloc(100)]))).toBe('DAMAGED');
  });

  it('rechaza más de 25 megapíxeles', async () => {
    expect(await problem(await png(5001, 5000))).toBe('PIXELS');
    expect(await problem(await png(5000, 5000))).toBe('aceptada');
  });

  // Estas se abren enteras en memoria: con 25 megapíxeles tumbarían el servicio de 384 MB (ADR 0011).
  it('una entrelazada o progresiva admite menos: lo que la web envía sin reducir (2560 × 2560)', async () => {
    const big = () => canvas(2600, 2600);
    expect(await problem(await big().png({ progressive: true }).toBuffer())).toBe('PIXELS');
    expect(await problem(await big().jpeg({ progressive: true }).toBuffer())).toBe('PIXELS');
    expect(await problem(await canvas(2560, 2560).jpeg({ progressive: true }).toBuffer())).toBe('aceptada');
    expect(await problem(await canvas(2560, 1920).png({ progressive: true }).toBuffer())).toBe('aceptada');
    expect(await problem(await big().jpeg().toBuffer())).toBe('aceptada');
  });
});
