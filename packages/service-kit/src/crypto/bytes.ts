/** Copia un Buffer a un Uint8Array con su propio ArrayBuffer, el tipo que Prisma espera en columnas bytea. */
export function toBytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(data);
}
