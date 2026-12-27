// R3 T415: imágenes generadas para los recorridos (nunca fotos de nadie). `phonePhoto` imita la de un celular: grande,
// guardada de lado, con la marca EXIF que dice cómo girarla.
import type { Page } from '@playwright/test';

export async function phonePhoto(page: Page, width = 4000, height = 2000): Promise<Buffer> {
  const url = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w as number;
      canvas.height = h as number;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.fillStyle = '#0e5a6e';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#f2c14e';
      context.fillRect(0, 0, canvas.width / 4, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.9);
    },
    [width, height],
  );
  const jpg = Buffer.from(url.split(',')[1] as string, 'base64');
  // APP1 "Exif" con una sola entrada: Orientation = 6 (girar 90° al mostrarla).
  const tiff = Buffer.from('4d4d002a0000000800010112000300000001000600000000' + '00000000', 'hex');
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif]);
  return Buffer.concat([jpg.subarray(0, 2), app1, jpg.subarray(2)]);
}
