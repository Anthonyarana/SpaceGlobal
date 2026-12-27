// R3 T413: reducir la foto en el navegador antes de subirla (FR-026), derecha aunque el celular la guarde girada.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitWithin, loadPhoto, PhotoFileError } from './photo';

const file = (size: number, type = 'image/jpeg') => new File([new Uint8Array(size)], 'foto', { type });

function browser(width: number, height: number, sizes: number[] = [1000]) {
  const drawn: Array<[number, number]> = [];
  const filled: string[] = [];
  const decode = vi.fn(() => Promise.resolve({ width, height, close: vi.fn() }));
  vi.stubGlobal('createImageBitmap', decode);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => {
      const context = {
        fillStyle: '',
        fillRect: () => filled.push(context.fillStyle),
        drawImage: (_: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]),
      };
      return context as never;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => {
    done(new Blob([new Uint8Array(sizes.shift() ?? 1000)], { type: type ?? 'image/png' }));
  });
  return { drawn, filled, decode };
}

describe('preparar una foto', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('caben en el lado máximo sin deformarse ni agrandarse', () => {
    expect(fitWithin(6000, 4000, 2560)).toEqual([2560, 1707]);
    expect(fitWithin(3000, 6000, 2560)).toEqual([1280, 2560]);
    expect(fitWithin(800, 600, 2560)).toEqual([800, 600]);
  });

  it('pide al navegador girarla como la tomó la cámara', async () => {
    const { decode } = browser(800, 600);
    const input = file(1000);
    expect((await loadPhoto(input)).upload).toBe(input);
    expect(decode).toHaveBeenCalledWith(input, { imageOrientation: 'from-image' });
  });

  it('para la vista previa no guarda en memoria la foto entera: hasta 10 pueden esperar', async () => {
    const { decode } = browser(2000, 1000);
    const { preview } = await loadPhoto(file(1000));
    expect([preview.width, preview.height]).toEqual([640, 320]);
    const bitmap = await (decode.mock.results[0]?.value as Promise<{ close: () => void }>);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('reduce la que mide más de 2560 px y conserva PNG para la transparencia', async () => {
    const { drawn, filled } = browser(4000, 3000);
    const { upload } = await loadPhoto(file(1000, 'image/png'));
    expect(drawn).toContainEqual([2560, 1920]);
    expect(upload.type).toBe('image/png');
    expect(filled).toEqual([]);
  });

  it('reduce la que pesa más de 5 MB hasta que quepa', async () => {
    const big = 6 * 1024 * 1024;
    const { filled } = browser(2000, 1000, [big, big, 900]);
    const { upload } = await loadPhoto(file(big, 'image/png'));
    expect(upload.size).toBe(900);
    expect(upload.type).toBe('image/jpeg');
    // Con fondo blanco: un logo transparente no puede quedar en negro.
    expect(filled).toEqual(['#fff', '#fff']);
  });

  it('dice si no es JPG ni PNG, o si no se puede abrir', async () => {
    browser(10, 10);
    await expect(loadPhoto(file(10, 'image/heic'))).rejects.toEqual(new PhotoFileError('type'));
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('dañada')));
    await expect(loadPhoto(file(10))).rejects.toEqual(new PhotoFileError('unreadable'));
  });
});
