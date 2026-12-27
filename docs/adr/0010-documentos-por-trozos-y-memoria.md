# ADR 0010: documentos por trozos y memoria en R2B

- **Estado**: Aceptado y medido en el computador de desarrollo; falta la VM 1
- **Fecha**: 2026-12-27 (T347)
- **Herramienta**: `scripts/measure-r2b.mjs`

## Contexto

Medición en el computador de desarrollo (`9cf6787`), con 10 negocios, 30 archivos de 5 MB, dos cargas a la vez y 200
inicios de sesión:

| Qué | Resultado | Límite |
|---|---|---|
| Consultas del panel (p95) | 34 ms | 2 s (SC-008) |
| Inicio de sesión (p95) | 154 ms | 2 s |
| Subir y descargar 5 MB (p95) | 282 y 120 ms | |
| `svc-identity` | 203,6 MiB, 53 % | 85 % |
| `svc-organizations` | 218,4 MiB, **85,3 %** | 85 % |

Al buscar la causa, 15 descargas a la vez del mismo documento agotaron los 256 MB y el servicio se cayó. Cada descarga
tenía el archivo entero en memoria, hasta tres veces, y nada limitaba cuántas había. Bastaba una cuenta con un negocio.

## Decisión

- Un documento se cifra y se entrega en trozos de 64 KB. Antes de entregar el primero se lee entero para comprobar que
  es auténtico: AES-GCM solo lo dice al final. El formato en disco no cambia y los archivos anteriores se abren igual.
- Nginx tampoco guarda en `/tmp` lo que descarga el personal: es memoria del gateway, que tiene 64 MB.
- Node limita sus objetos a 96 MB (`--max-old-space-size`); el servicio usa unos 41.
- La medición agrega 30 descargas a la vez. El porcentaje se calcula con el menor entre `memory.peak`, que incluye la caché
  de archivos que Linux suelta, y `VmHWM`, que incluye código compartido. Con ese cálculo la primera medición habría
  dado 83,8 %: el cambio de cálculo no sustituye al arreglo.

## Resultado con el arreglo

Misma carga más 90 descargas de 30 en 30, en el computador de desarrollo (`6c9d5e3`), sin respuestas inesperadas:

| Qué | Resultado |
|---|---|
| Consultas del panel (p95) | 37 ms |
| Inicio de sesión (p95) | 134 ms |
| Subir y descargar 5 MB (p95) | 202 y 113 ms |
| 30 descargas a la vez (p95) | 923 ms |
| `svc-identity` | 217,6 MiB, **56,7 %** |
| `svc-organizations` | 190,8 MiB, **74,5 %** (`memory.peak` llegó a 256,6 MiB con la caché de archivos) |

## Consecuencias

- Con 256 MB y Node 24, fuera de Docker: 60 descargas a la vez, tres veces seguidas, sin errores ni reinicios. La memoria
  propia se estabiliza en unos 189 MiB (74 %); antes seguía subiendo.
- Cada descarga descifra el archivo dos veces.
- Las cargas siguen entrando enteras en memoria: por eso se mantiene el máximo de dos a la vez.

## Alternativas descartadas

Subir el límite de memoria (el fallo volvería con más descargas); un máximo de descargas a la vez (una conexión lenta
ocuparía el turno); entregar sin comprobar antes (podría salir contenido alterado).
