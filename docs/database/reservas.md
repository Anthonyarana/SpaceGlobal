# Base de datos `sg_reservations`

Dueño: `svc-reservations`. La verdad son las migraciones de `apps/svc-reservations/prisma/migrations/`; las ya aplicadas
no se editan. Modelo previsto: [plan.md](../../specs/004-catalog/plan.md).

## Roles

- `sg_reservations_migrator`: dueño; solo para migraciones.
- `sg_reservations_app`: lo usa el servicio. No crea ni cambia tablas.

## Tablas y permisos de la aplicación

| Tabla | Para qué | Permisos |
|---|---|---|
| `reservas.horario` | Versión del horario de cada recurso y quién lo cambió | Leer, insertar, actualizar |
| `reservas.horario_semanal` | Tramos: día (1 es lunes), inicio y duración en minutos | Leer, insertar, borrar (se reemplazan) |
| `reservas.bloqueo` | Periodo bloqueado, tipo y quién; no se borra, se anula | Leer, insertar, actualizar solo `anulado_por` y `anulado_en` |
| `reservas.bloqueo_unidad` | Unidades de un bloqueo; sin filas es todo el recurso | Leer, insertar |
| `reservas.ajuste_negocio` | Anticipación (2 a 168 horas) y tiempo libre (0 a 120 minutos) de cada negocio, con `version`; sin fila valen 24 horas y sin tiempo libre | Leer, insertar, actualizar |

El horario son horas del reloj del lugar, sin zona. El inicio y el fin de un bloqueo son instantes (UTC). El recurso, las
unidades y las personas se guardan solo como ids: están en `sg_catalog` y `sg_identity`.

## Crear la base en una PC que ya tenía datos

`pnpm secrets:dev` y `pnpm db:init:reservations`. Se puede repetir sin daño y no toca `pgdata` ni las otras bases.
