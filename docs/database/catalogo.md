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
| `catalogo.categoria_recurso` | Lista fija de categorías por clase | Leer |
| `catalogo.recurso` | Lo que registra un negocio, con `version`; archivar no borra | Leer, insertar, actualizar |
| `catalogo.espacio_detalle` | Aforo, área y piso de un espacio | Leer, insertar, actualizar |
| `catalogo.caracteristica_recurso` | Características que escribe el negocio | Leer, insertar, actualizar, borrar |
| `catalogo.foto_recurso` | Fotos, con su orden y texto alternativo | Leer, insertar, actualizar, borrar |
| `catalogo.unidad_inventario` | Cada objeto de un equipo o mobiliario, con su código; `retirado_en` si ya salió | Leer, insertar, actualizar |
| `catalogo.movimiento_inventario` | Historial: tipo, motivo, cuántas, quién (`usuario_id`) y cuándo | Leer, insertar |
| `catalogo.movimiento_unidad` | Qué unidades movió cada uno y dónde estaban | Leer, insertar |
| `catalogo.nota_movimiento` | Nota opcional, aparte para poder quitarla | Leer, insertar, borrar |
| `catalogo.oferta_recurso` | La oferta de un recurso (una por recurso): título, precio, mínimo, cancelación, estado, `version` y el descuento de hora ociosa (`descuento_porcentaje`, `_dias`, `_inicio`, `_duracion`: los cuatro o ninguno) | Leer, insertar, actualizar |
| `catalogo.registro_cambio` | Quién guardó, cambió el precio, publicó, pausó o puso y quitó el logo, y cuándo | Leer, insertar |

El código de una unidad es único por negocio sin distinguir mayúsculas (`empresa_id`, `codigo_clave`). `recurso.cantidad`
solo se usa en servicios y personal.

`registro_cambio` también es de solo inserción, con sus disparadores.

El historial es de solo inserción: además de los permisos, unos disparadores rechazan editar, borrar o vaciar los
movimientos, incluso a `sg_catalog_migrator`. Una nota se borra, pero no se edita ni se copia a otro sitio.

El establecimiento se guarda como id (`establecimiento_id`), con copia de su país y zona horaria.

El negocio y la persona se guardan solo como ids (`empresa_id`, `usuario_id`): el negocio está en `sg_organizations` y
la cuenta en `sg_identity`. El nombre público lo ve cualquiera en el catálogo; la razón social nunca se copia aquí.

## Fotos

Los archivos están en el volumen `fotos` (`/data/photos`), no en la base: `<id>-list.webp` y `<id>-page.webp`, donde el id
es el `logo_id` o el `archivo_id` de una foto de recurso.
No se cifran (son para publicar) y el original no se guarda. Se respaldan junto a `documentos`. Una limpieza diaria borra
los que ya no tienen registro, con más de una hora. **Nunca** borrar el volumen ni usar `docker compose down -v`.

## Catálogo público

No tiene tablas propias. Lee `oferta_recurso` (publicadas, de la más reciente a la más antigua, con índice parcial por
`publicada_en`), su `recurso`, sus fotos y `perfil_publico`. Que el negocio siga verificado y el local activo no se
guarda aquí: se pregunta a `svc-organizations` en cada consulta, y el horario a `svc-reservations`. Medido con 20 025
ofertas inventadas (ADR 0011).

Desde R4 (fase 1) el catálogo público filtra en SQL por categoría, establecimiento (los de una ciudad los da organizaciones),
precio por hora y capacidad o cantidad. No agrega tablas ni columnas. Copia de la base: [copia-de-la-base.md](./copia-de-la-base.md).

## Crear la base en una PC que ya tenía datos

`pnpm db:init:catalog`. Se puede repetir sin daño y no toca `pgdata` ni las otras bases.
