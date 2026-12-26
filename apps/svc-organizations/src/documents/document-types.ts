// Nombres de la base y del contrato para los documentos (spec 003, FR-015).
import type { DocumentState, DocumentType } from '@spaceglobal/contracts';

export const DOCUMENT_TO_DB: Record<DocumentType, string> = {
  RUC: 'RUC',
  NATIONAL_ID: 'CEDULA',
  PASSPORT: 'PASAPORTE',
  APPOINTMENT: 'NOMBRAMIENTO',
  REPRESENTATIVE_ID: 'IDENTIDAD_REPRESENTANTE',
  DESIGNATION: 'DESIGNACION',
  AUTHORITY_ID: 'IDENTIDAD_AUTORIDAD',
};

/** Los reemplazados no salen de la base: no tienen nombre en el contrato. */
export const STATE_FROM_DB: Record<string, DocumentState> = {
  CARGADO: 'UPLOADED',
  ENVIADO: 'SENT',
  APROBADO: 'APPROVED',
  OBSERVADO: 'OBSERVED',
};

export const REPLACED = 'REEMPLAZADO';

/** Estados del expediente en los que quien administra puede cambiar documentos (spec 003, FR-020). */
export function canReplace(fileStatus: string, documentStatus: string | undefined): boolean {
  if (fileStatus === 'PENDIENTE' || fileStatus === 'RECHAZADA') return true;
  // Con observaciones solo se cambia lo observado (o lo que ya se volvió a cargar) y lo que falte.
  if (fileStatus === 'CON_OBSERVACIONES') return documentStatus !== 'ENVIADO' && documentStatus !== 'APROBADO';
  return false;
}

export function canSubmit(fileStatus: string, required: ReadonlyArray<string | undefined>): boolean {
  if (!['PENDIENTE', 'CON_OBSERVACIONES', 'RECHAZADA'].includes(fileStatus)) return false;
  if (required.some((status) => status === undefined || status === 'OBSERVADO')) return false;
  // Tras un rechazo hay que cambiar al menos un documento.
  return fileStatus !== 'RECHAZADA' || required.includes('CARGADO');
}
