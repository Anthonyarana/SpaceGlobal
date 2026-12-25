# ADR 0007: medición de memoria y tiempo en R2

- **Estado**: **Pendiente de medir.** Se completa con el resultado obtenido en el PC del proyecto.
- **Fecha**: pendiente
- **Código medido**: pendiente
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
| `svc-identity` | 384 MB | pendiente | pendiente | pendiente | pendiente (inicio de sesión) |
| `svc-organizations` | 256 MB | pendiente | pendiente | pendiente | pendiente |

## Decisión

Pendiente. Criterio (plan.md, "Límites de memoria"): si un servicio supera el 85 % de su límite, ese límite no se
da por bueno y se revisa antes de aceptar usuarios reales.
