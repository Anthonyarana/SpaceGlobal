// R2B T347: entrega un documento por trozos. Con el archivo entero en memoria, 15 descargas a la vez agotaban los
// 256 MB del servicio y lo reiniciaban.
import { pipeline } from 'node:stream/promises';
import type { DocumentFormat, DocumentType } from '@spaceglobal/contracts';
import type { Response } from 'express';
import type { StoredContent } from './file-store.js';

const MIME: Record<DocumentFormat, string> = { PDF: 'application/pdf', JPG: 'image/jpeg', PNG: 'image/png' };

export interface DocumentFile extends StoredContent {
  format: DocumentFormat;
  type: DocumentType;
}

export async function sendDocument(res: Response, file: DocumentFile): Promise<void> {
  // Las imágenes se ven en la página; un PDF se descarga. El nombre no lleva ningún dato de la persona.
  res.setHeader('Content-Type', MIME[file.format]);
  res.setHeader('Content-Length', file.size);
  res.setHeader(
    'Content-Disposition',
    `${file.format === 'PDF' ? 'attachment' : 'inline'}; filename="documento-${file.type.toLowerCase()}.${file.format.toLowerCase()}"`,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  try {
    await pipeline(file.content, res);
  } catch (error) {
    // Quien descargaba cerró la conexión: no hay a quién responder ni es un error del servicio.
    if ((error as { code?: string }).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  }
}
