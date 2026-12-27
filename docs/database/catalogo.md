# Base de datos `sg_catalog`

Dueño: `svc-catalog`. La verdad son las migraciones de `apps/svc-catalog/prisma/migrations/`; las ya aplicadas no se
editan. Modelo previsto para todo R3: [plan.md](../../specs/004-catalog/plan.md).

## Roles

- `sg_catalog_migrator`: dueño; solo para migraciones.
- `sg_catalog_app`: lo usa el servicio. No crea ni cambia tablas.

## Tablas y permisos de la aplicación

| Tabla | Para qué | Permisos |
|---|---|---|
| `catalogo.perfil_publico` | Nombre público (puede faltar) y `logo_id` del negocio, con `version` | Leer, insertar, actualizar |
| `catalogo.nombre_publico_historial` | Cada nombre que tuvo, desde cuándo y quién lo puso | Leer, insertar |

El negocio y la persona se guardan solo como ids (`empresa_id`, `usuario_id`): el negocio está en `sg_organizations` y
la cuenta en `sg_identity`. El nombre público lo ve cualquiera cuando haya catálogo; la razón social nunca se copia aquí.

## Fotos

Los archivos están en el volumen `fotos` (`/data/photos`), no en la base: `<logo_id>-list.webp` y `<logo_id>-page.webp`.
No se cifran (son para publicar) y el original no se guarda. Se respaldan junto a `documentos`. Una limpieza diaria borra
los que ya no tienen registro, con más de una hora. **Nunca** borrar el volumen ni usar `docker compose down -v`.

## Crear la base en una PC que ya tenía datos

`pnpm db:init:catalog`. Se puede repetir sin daño y no toca `pgdata` ni las otras bases.
