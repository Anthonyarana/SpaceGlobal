# ADR 0009: documentos de verificación cifrados en un volumen propio

- **Estado**: Aceptado
- **Fecha**: 2026-12-27 (R2B, spec 003)

## Contexto

Los negocios suben documentos con datos personales (cédulas, nombramientos) de hasta 5 MB.

## Decisión

- El archivo se guarda cifrado (AES-256-GCM, clave propia `organizations-files-key`) en el volumen `documentos`; la base
  guarda formato, tamaño y huella.
- El tipo se reconoce por el contenido, no por el nombre.
- Solo la ruta de documentos admite 5 MB en Nginx; `svc-organizations` atiende dos cargas a la vez y una cuenta, 30 en 24
  horas.
- Cada vista del personal se registra antes de entregar el archivo.
- La limpieza diaria borra los archivos sin fila con más de una hora.

## Alternativas descartadas

Guardarlos en PostgreSQL (crecen la base y sus respaldos); un servicio de almacenamiento de objetos (otra pieza que
operar en una sola máquina); confiar solo en el cifrado del disco (quien lea el volumen vería los documentos).

## Consecuencias

- Un respaldo necesita la base, el volumen y la clave: sin la clave los documentos se pierden.
- No hay análisis antivirus ni rotación de la clave.
