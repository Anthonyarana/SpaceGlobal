# Base de datos `sg_organizations`

Dueño: `svc-organizations`. Detalle de columnas y reglas:
[data-model.md](../../specs/002-organizations-locations/data-model.md). La verdad son las migraciones de
`apps/svc-organizations/prisma/migrations/`; las ya aplicadas no se editan.

## Roles

- `sg_organizations_migrator`: dueño; solo para migraciones.
- `sg_organizations_app`: lo usa el servicio. No crea ni cambia tablas.

## Tablas y permisos de la aplicación

| Tabla | Para qué | Permisos |
|---|---|---|
| `organizacion.catalogo_version`, `pais`, `pais_zona_horaria`, `division`, `ciudad` | Catálogo de lugares (Ecuador, INEC) | Leer |
| `organizacion.empresa` | El negocio | Leer, insertar, actualizar |
| `organizacion.establecimiento` | Sus locales; se desactivan, no se borran | Leer, insertar, actualizar |
| `organizacion.miembro` | Quién pertenece, con qué papel y si puede reservar a nombre del negocio (`puede_reservar`); salir cierra la fila | Leer, insertar, actualizar |
| `organizacion.invitacion` | Invitaciones; guarda solo el hash del enlace | Leer, insertar, actualizar |
| `organizacion.limite_origen` | Límite de enlaces por origen | Leer, insertar, actualizar, borrar |
| `organizacion.intento_limitado` | Máximo 5 registros o correcciones de RUC, y 30 cargas de documentos, en 24 h | Leer, insertar, borrar |
| `organizacion.registro_actividad` | Auditoría, sin datos personales | Leer, insertar |
| `organizacion.evento_outbox` | Avisos para otros servicios, escritos junto con el cambio; solo ids (hoy `company.suspended`; migración `20270201000100_avisos_de_suspension`) | Leer, insertar, actualizar solo `enviado_en` |
| `proveedores.expediente` | Estado de verificación del negocio | Leer, insertar, actualizar |
| `proveedores.verificacion` | Historial de ese estado | Leer, insertar |
| `proveedores.documento_proveedor` | Documentos del negocio; uno enviado no se borra | Leer, insertar, actualizar, borrar |
| `proveedores.decision_proveedor` | Decisiones del gerente con su motivo | Leer, insertar |

Los estados del expediente solo cambian como dice FR-020 de la especificación 003: lo impone un disparador.
`datos_cambiados` marca un negocio suspendido que cambió su RUC o tipo; al reactivarlo vuelve a Pendiente.
`registro_actividad` guarda quién del personal abrió la lista o un negocio, quién vio o revisó cada documento y quién
decidió, sin el texto de los motivos. Desde la fase 6 también quién vio el historial de negocios
(`HISTORIAL_CONSULTADO`, migración `20270103000100_historial_consultado`) y cada vez que se entrega la dirección exacta a
quien reservó (`DIRECCION_CONSULTADA`, con el id de la reserva; migración `20270128000100_direccion_consultada`). Desde la fase 7 de R4, quién autorizó o quitó el permiso de reservar
(`PERMISO_RESERVAR`, migración `20270130000100_permiso_reservar`).

## Datos protegidos

- Cifrados (AES-256-GCM): razón social, RUC y direcciones del negocio y de los locales.
- Documentos: el archivo está en el volumen `documentos`, cifrado con `organizations-files-key`; la base guarda formato,
  tamaño y huella. Las observaciones y los motivos se guardan cifrados. Un respaldo necesita la base, el volumen y
  la clave.
- `empresa.identificacion_indice`: HMAC de `pais:ruc`; con él el RUC es único por país.
- Las personas se guardan solo como `usuario_id`; sus nombres están en `sg_identity`.

## Limpieza diaria

Borra los intentos de más de 24 horas, las ventanas de origen terminadas y los archivos de documentos sin fila en la
base de hace más de una hora. No toca `registro_actividad`.
