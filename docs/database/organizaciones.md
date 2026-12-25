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
| `organizacion.miembro` | Quién pertenece y con qué papel; salir cierra la fila | Leer, insertar, actualizar |
| `organizacion.invitacion` | Invitaciones; guarda solo el hash del enlace | Leer, insertar, actualizar |
| `organizacion.limite_origen` | Límite de enlaces por origen | Leer, insertar, actualizar, borrar |
| `organizacion.intento_limitado` | Máximo 5 registros o correcciones de RUC en 24 h | Leer, insertar, borrar |
| `organizacion.registro_actividad` | Auditoría, sin datos personales | Leer, insertar |
| `proveedores.expediente` | Estado de verificación del negocio | Leer, insertar, actualizar |
| `proveedores.verificacion` | Historial de ese estado | Leer, insertar |

## Datos protegidos

- Cifrados (AES-256-GCM): razón social, RUC y direcciones del negocio y de los locales.
- `empresa.identificacion_indice`: HMAC de `pais:ruc`; con él el RUC es único por país.
- Las personas se guardan solo como `usuario_id`; sus nombres están en `sg_identity`.

## Limpieza diaria

Borra los intentos de más de 24 horas y las ventanas de origen terminadas. No toca `registro_actividad`.
