# ADR 0011: fotos y memoria de `svc-catalog` en R3

- **Estado**: Aceptado; **falta medir** en el computador de desarrollo (T414) y en la VM 1
- **Fecha**: 2026-12-27
- **Herramienta**: `scripts/measure-r3.mjs`

## Contexto

`svc-catalog` abre fotos de hasta 25 megapíxeles con `sharp` dentro de 384 MB (plan.md, "Memoria"). Al programarlo se
probó `sharp` suelto, fuera de Docker y sin el servicio: una PNG entrelazada o una JPG progresiva de 5000 × 5000 se abren
enteras en memoria y llegaron a unos 325 a 376 MiB, con archivos de menos de 2 MB.

## Decisión

- Una foto a la vez; 4 esperan sin que se haya leído su archivo; `sharp` con `concurrency(1)` y `cache(false)`.
- Las PNG entrelazadas y las JPG progresivas o de varias pasadas se admiten hasta 2560 × 2560, que es lo máximo que la
  web envía sin reducir. Las demás, hasta 25 megapíxeles.
- Las fotos se entregan por trozos desde el disco (ADR 0010), reservando solo lo que mide cada archivo.
- `MALLOC_MMAP_THRESHOLD_=131072`: la memoria usada para abrir una foto vuelve al sistema.
- `--max-semi-space-size=8`: con muchas peticiones, Node reservaba unos 170 MB para objetos usando unos 40.
- La medición sube 30 logos, 3 a la vez, con las imágenes más pesadas que se admiten, mientras 30 vistas piden logos.
  Falla si el servicio pasa del 85 % de su memoria, si se reinicia o si hay respuestas inesperadas.

## Lo observado al programarlo

Fuera de Docker (Linux de 2 núcleos en la nube), con el guion y el servicio completo. Sirve para comparar, **no** es la
medición:

| Ajustes | Pico del proceso (VmHWM) |
|---|---|
| Solo `--max-old-space-size=96` y `MALLOC_ARENA_MAX=2` | unos 490 MB |
| Más `MALLOC_MMAP_THRESHOLD_` | unos 370 MB |
| Más `--max-semi-space-size=8` | unos 263 MB |

En la revisión se repitió dos veces seguidas con un límite real de 384 MB y sin reiniciar: 262 y 265 MB (69 %), sin cierres
ni respuestas inesperadas.

## Resultado

| Qué | Resultado | Límite |
|---|---|---|
| Pico de `svc-catalog` | pendiente | 85 % de 384 MB |
| Reinicios | pendiente | 0 |
| Subir un logo (p95) | pendiente | |
| Ver un logo (p95) | pendiente | 2 s (SC-003) |

## Alternativas descartadas

Subir el límite de memoria (una imagen más grande volvería a agotarlo); rechazar todas las progresivas (muchas fotos
legítimas lo son).
