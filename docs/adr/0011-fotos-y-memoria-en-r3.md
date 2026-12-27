# ADR 0011: fotos y memoria de `svc-catalog` en R3

- **Estado**: Aceptado; medido en el computador de desarrollo (T414), falta la VM 1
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

En el computador de desarrollo, con Docker Desktop y contenedores recién creados (2026-12-27, commit `783e11a`): 33 subidas
y 7356 vistas.

| Qué | Resultado | Límite |
|---|---|---|
| Pico de `svc-catalog` | **61,5 %**: proceso 236 MiB (contenedor 249,5 MiB) | 85 % de 384 MB |
| Reinicios | 0 | 0 |
| Subir un logo (p95) | 4,4 s (mitad: 1,5 s), con las imágenes más pesadas y de una en una | |
| Ver un logo (p95) | 0,12 s (máximo 0,6 s) | 2 s (SC-003) |

**Con fotos de espacios** (fase 3, 1600 px; mismo equipo y fecha, commit `fc0ad3b`): 33 subidas y 12 966 vistas.

| Qué | Resultado | Límite |
|---|---|---|
| Pico de `svc-catalog` | **65,5 %**: proceso 251 MiB (contenedor 271 MiB) | 85 % de 384 MB |
| Reinicios | 0 | 0 |
| Subir una foto (p95) | 8,4 s (mitad: 2,4 s), con las imágenes más pesadas y de una en una | |
| Ver una foto (p95) | 0,12 s (máximo 0,6 s) | 2 s (SC-003) |

## Alternativas descartadas

Subir el límite de memoria (una imagen más grande volvería a agotarlo); rechazar todas las progresivas (muchas fotos
legítimas lo son).
