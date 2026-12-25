# ADR 0007: medición de memoria y tiempo en R2

- **Estado**: Medido en el computador de desarrollo; los dos límites se dan por buenos en ese equipo
- **Fecha**: 2026-12-25 (T223)
- **Código medido**: commit `e4cc7e2` (rama `002-organizations-locations`)
- **Herramienta**: `scripts/measure-r2.mjs`

## Cómo se mide

Computador de desarrollo con Docker Desktop (**no es la VM 1**), sin intercambio, con los contenedores recién
creados. Carga: 400 inicios de sesión (40 cuentas, 8 a la vez, como en R1) y a la vez 20 negocios con su local,
invitación, aceptación y 5 vueltas por sus pantallas. Se anotan `memory.peak`, `VmHWM` y el p95.

```sh
docker compose up -d --build --force-recreate
node scripts/measure-r2.mjs
```

## Resultado

| Servicio | Límite | `memory.peak` | `VmHWM` | % del límite | p95 |
|---|---|---|---|---|---|
| `svc-identity` | 384 MB | 218,1 MiB | 237,9 MiB | **57 %** | 204 ms (inicio de sesión) |
| `svc-organizations` | 256 MB | 122,5 MiB | 152,1 MiB | **48 %** | 82 ms |

- 400 inicios de sesión y 700 peticiones de negocios en 5 segundos, sin ninguna respuesta inesperada.
- El porcentaje es el de `memory.peak`. `VmHWM` incluye páginas compartidas; con él serían 62 % y 59 %.
- El inicio de sesión fue más lento que en R1 (p95 de 81 ms) porque aquí se atienden a la vez los negocios. Sigue muy
  por debajo de los 2 segundos de SC-002.

## Decisión

Criterio (plan.md, "Límites de memoria"): ningún servicio debe superar el 85 % de su límite. **Los dos cumplen**, así
que se mantienen 384 MB para `svc-identity` y 256 MB para `svc-organizations`.

**Uso acumulado** (commit `df18262`, mismo día): en R1 el pico más alto no salió de una carga corta, sino del uso
acumulado ([ADR 0004](./0004-medicion-memoria-y-acceso.md)). Se repitió la medición después de los 114 recorridos de
navegador, sin reiniciar los contenedores: `svc-identity` llegó a 208,9 MiB (**54,4 %**) y `svc-organizations` a
136,8 MiB (**53,4 %**), con p95 de 167 y 65 ms. También cumplen.

**Pendiente**: repetir todo en la VM 1, con PostgreSQL en la VM 3, antes de aceptar usuarios reales.
