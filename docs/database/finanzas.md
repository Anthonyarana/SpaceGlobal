# Base de datos `sg_finance`

Dueño: `svc-finance`. La verdad son las migraciones de `apps/svc-finance/prisma/migrations/`; las ya aplicadas no se
editan. Diseño: [plan.md](../../specs/005-reservations/plan.md), sección 4.

El pago es **simulado**: no hay tarjetas, cuentas ni ningún dato de pago.

## Roles

- `sg_finance_migrator`: dueño; solo para migraciones.
- `sg_finance_app`: lo usa el servicio. No crea ni cambia tablas.

## Tablas y permisos de la aplicación

| Tabla | Para qué | Permisos |
|---|---|---|
| `pagos.pago` | Un resultado por intento de cada reserva: aprobado, rechazado o cerrado, con monto, moneda, país y zona | Leer, insertar. Nada se edita ni se borra |
| `pagos.devolucion` | Devolución total simulada de una reserva: motivo, monto, moneda y fecha (migración `20270202000100_devoluciones`) | Leer, insertar. Nada se edita ni se borra |

## Lo que la base impide sola

- Dos resultados del mismo intento (clave: reserva e intento).
- Dos cobros aprobados de una reserva, o un cobro después de cerrarla (índice único parcial sobre `reserva_id` de lo que no
  es un rechazo).
- Dos devoluciones de una reserva (clave: la reserva).

El cierre (`CLOSED`) es lo que reservas pide antes de soltar un horario con un pago en curso: un cobro que llegue tarde se
rechaza.

## Crear la base en una PC que ya tenía datos

`pnpm secrets:dev` y `pnpm db:init:finance`. Se puede repetir sin daño y no toca `pgdata` ni las otras bases.
