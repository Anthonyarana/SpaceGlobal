// R3 T413: prepara la foto en el navegador (FR-026). Si pesa más de 5 MB o mide más de 2560 px de lado, se vuelve a
// dibujar más pequeña. Se pide girarla como la tomó la cámara: las del celular suelen venir giradas. El servidor
// comprueba y limpia la imagen por su cuenta.
import { PHOTO_MAX_BYTES } from '@spaceglobal/contracts';

export const MAX_SIDE = 2560;
const PREVIEW_SIDE = 640;
const TYPES = ['image/jpeg', 'image/png'];

export class PhotoFileError extends Error {
  constructor(readonly problem: 'type' | 'unreadable') {
    super(problem);
  }
}

export interface PreparedPhoto {
  /** Lo que se sube. */
  upload: Blob;
  /** La foto ya derecha y pequeña, para la vista previa: hasta 10 enteras a la vez agotarían la memoria de un celular. */
  preview: CanvasImageSource & { width: number; height: number };
}

export function fitWithin(width: number, height: number, side: number): [number, number] {
  const scale = Math.min(1, side / Math.max(width, height));
  return [Math.round(width * scale), Math.round(height * scale)];
}

function draw(source: CanvasImageSource, width: number, height: number, type: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoFileError('unreadable');
  // JPG no tiene transparencia: sin esto, el fondo de un logo saldría negro.
  if (type === 'image/jpeg') {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PhotoFileError('unreadable'))), type, 0.9),
  );

export async function loadPhoto(file: File): Promise<PreparedPhoto> {
  if (!TYPES.includes(file.type)) throw new PhotoFileError('type');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new PhotoFileError('unreadable');
  });
  try {
    // Como PNG: la vista previa conserva la transparencia.
    const preview = draw(bitmap, ...fitWithin(bitmap.width, bitmap.height, PREVIEW_SIDE), 'image/png');
    return { upload: await reduce(file, bitmap), preview };
  } finally {
    bitmap.close();
  }
}

async function reduce(file: File, bitmap: ImageBitmap): Promise<Blob> {
  if (file.size <= PHOTO_MAX_BYTES && Math.max(bitmap.width, bitmap.height) <= MAX_SIDE) return file;
  // PNG conserva la transparencia; si ni reducida cabe, pasa a JPG.
  let type = file.type;
  for (let side = MAX_SIDE; side >= 320; side = Math.round(side * 0.75)) {
    const canvas = draw(bitmap, ...fitWithin(bitmap.width, bitmap.height, side), type);
    const upload = await encode(canvas, type);
    if (upload.size <= PHOTO_MAX_BYTES) return upload;
    type = 'image/jpeg';
  }
  throw new PhotoFileError('unreadable');
}
