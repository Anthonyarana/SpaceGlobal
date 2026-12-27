// R3 T412: entrega una foto por trozos desde el disco (ADR 0010), después de comprobar el permiso. El navegador puede
// reutilizarla 5 minutos, y ningún otro intermediario (plan.md, "Fotos").
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { PhotoSize } from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';

export async function sendPhoto(
  req: Request,
  res: Response,
  photo: { id: string; read: () => Promise<{ length: number; content: Readable } | null> },
  size: PhotoSize,
): Promise<void> {
  const etag = `"${photo.id}-${size}"`;
  const headers = { 'Cache-Control': 'private, max-age=300', ETag: etag };
  if (req.headers['if-none-match'] === etag) {
    res.status(304).set(headers).end();
    return;
  }
  const file = await photo.read();
  // Se quitó o cambió justo ahora.
  if (!file) throw Problems.notFound();
  res.set({
    ...headers,
    'Content-Type': 'image/webp',
    'Content-Length': String(file.length),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  try {
    await pipeline(file.content, res);
  } catch (error) {
    // Quien la pedía cerró la conexión: no es un error del servicio.
    if ((error as { code?: string }).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  }
}
