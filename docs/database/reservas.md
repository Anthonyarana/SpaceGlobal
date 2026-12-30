# Base de datos `sg_reservations`

Dueño: `svc-reservations`. La verdad son las migraciones de `apps/svc-reservations/prisma/migrations/`; las ya aplicadas
no se editan. Modelo previsto: [plan.md](../../specs/004-catalog/plan.md) y, desde R4, [plan.md](../../specs/005-reservations/plan.md).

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
| `reservas.reserva` | Horario guardado o reservado con lo que valía entonces: precio, desglose, total, comisión, cancelación, condiciones, tiempo libre, moneda, país y zona | Leer, insertar, actualizar solo `estado`, `vence_en`, `pago_intento_id`, `pago_desde`, `condiciones_aceptadas`, `aceptadas_en`, `vista_en` y `pagos_rechazados` (cuántos pagos rechazados lleva: con 10 no admite más) |
| `reservas.reserva_historial` | Cada estado por el que pasó, con la fecha y quién (`por`: la persona, el negocio o automático; migración `20270128000100_historial_quien`). Una reserva confirmada que termina pasa a Completada | Leer, insertar |
| `reservas.asignacion_recurso` | Una fila por unidad o lugar apartado, con su periodo (incluye el tiempo libre) y si sigue activa | Leer, insertar, actualizar solo `activa` |
| `reservas.control` | Versión, veda (`vedado_hasta`) y permiso en curso (`cambio_id`) de cada recurso o establecimiento que cambia | Leer, insertar, actualizar |
| `reservas.evento_outbox` | Avisos para otros servicios, escritos junto con el cambio (hoy `booking.refund-due`, que se entrega a finanzas; `confirmado_en` dice que ya la hizo, migración `20270202000100_entrega_devoluciones`) | Leer, insertar, actualizar solo `enviado_en` y `confirmado_en` |
| `reservas.evento_procesado` | Avisos de otros servicios ya aplicados (hoy la suspensión de un negocio; migración `20270201000100_suspension`): uno repetido no hace nada y lo guardado antes de la suspensión no se confirma | Leer, insertar |

## Lo que la base impide sola (R4)

- Dos horarios guardados (`HELD`) de la misma persona (`reserva_un_guardado`, índice único parcial). Uno vencido que el barrido
  todavía no anotó sigue en el índice: el servicio lo vence antes de guardar otro.
- Dos asignaciones activas de la misma unidad del mismo recurso con periodos que se cruzan (`asignacion_recurso_sin_cruce`, extensión
  `btree_gist` en el esquema `reservas`).
- Reservar lo bloqueado y bloquear lo reservado (disparadores, con el mismo turno por recurso que usa el servicio). Un
  guardado vencido o una reserva que ya terminó no cuentan.
- Una reserva que pasa a Vencida o Anulada deja de apartar (`reserva_libera`).
- Solo lo guardado puede tener un pago en curso, y siempre con las condiciones aceptadas (`reserva_pago_ck`). Lo que se
  está pagando no se bloquea aunque haya pasado su hora de vencer.
- Una sola devolución anotada por reserva (`evento_outbox_uno_por_reserva`).

El horario son horas del reloj del lugar, sin zona. El inicio y el fin de un bloqueo son instantes (UTC). El recurso, las
unidades y las personas se guardan solo como ids: están en `sg_catalog` y `sg_identity`.

`reserva.empresa_solicitante_id` es el negocio a cuyo nombre se reservó (vacío si es a nombre propio). Desde la fase 7
tiene su índice parcial para listar (migración `20270130000100_reservas_del_negocio`).

`reserva.vista_en` es cuándo alguien que administra el negocio que ofrece abrió por primera vez la reserva; vacía y
confirmada alguna vez es «nueva» (migración `20270131000100_reservas_recibidas`, con el índice por negocio y fecha en que se
hizo). El nombre y el correo de quien reservó no se guardan en esta base.

## Crear la base en una PC que ya tenía datos

`pnpm secrets:dev` y `pnpm db:init:reservations`. Las migraciones nuevas se aplican solas al reconstruir. Se puede repetir sin daño y no toca `pgdata` ni las otras bases.
