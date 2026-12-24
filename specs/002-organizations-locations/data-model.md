# Data Model: Organizaciones y ubicación

- Los identificadores son `uuid` y las fechas `timestamptz`.
- El sufijo `_cifrado` o `_cifrada` indica AES-256-GCM, ligado a su columna. `_indice` y `_hash` son huellas que
  no se pueden revertir.
- Las claves foráneas existen solo dentro de un esquema (principio III). Hacia otro esquema o servicio se guarda
  solo el identificador.

## 1. Cambios en `sg_identity` (dueño: `svc-identity`)

### `identidad.usuario`: tres columnas nuevas

| Columna | Tipo | Regla |
|---|---|---|
| `pais_codigo` | `char(2)` null | ISO 3166-1 alfa-2. Vacío solo en cuentas creadas antes de R2 |
| `division_codigo` | `varchar(8)` null | Solo con país. En Ecuador, código INEC de provincia (`01`–`24`) |
| `ciudad_codigo` | `varchar(8)` null | Solo con división. En Ecuador, código INEC de cantón (`0101`…) |

- `CHECK (division_codigo IS NULL OR pais_codigo IS NOT NULL)` y
  `CHECK (ciudad_codigo IS NULL OR division_codigo IS NOT NULL)`.
- Sin claves foráneas: el catálogo es de `svc-organizations`. El servicio valida los códigos con `packages/geo`
  (research §2).
- La pertenencia de la ciudad a la provincia se valida en el servicio con el mismo paquete.

### `identidad.documento_legal`: una fila nueva

`('PRIVACIDAD', '0.2', 'es', <texto>, es_borrador = true, vigente_desde = <fecha de la migración>)`. La fila `0.1`
no cambia.

### `identidad.registro_actividad`: tipos nuevos

`UBICACION_ACTUALIZADA` y `DATOS_PERSONALES_CONSULTADOS`. El segundo registra cada llamada a
`/internal/users/display`: servicio que pregunta, usuario que pregunta, finalidad (`EQUIPO`,
`VISTA_PREVIA_INVITACION`, `LISTA_INVITACIONES`, `HISTORIAL_VERIFICACION`), cantidad de personas y campos entregados, sin valores legibles.

### Migraciones nuevas de `svc-identity`

| Migración | Contenido |
|---|---|
| `20261225000100_ubicacion_usuario` | Agrega las tres columnas opcionales y las dos restricciones. No modifica filas |
| `20261225000200_privacidad_0_2` | Inserta la versión `0.2` del aviso de privacidad |
| `20261226000100_actividad_detalle` | Columna `detalle` (jsonb sin datos personales) en `registro_actividad`: servicio y cantidad de las consultas internas |

Las migraciones de R1 no se editan. Las cuentas de R1 quedan con `pais_codigo` vacío. La versión anterior de la
aplicación sigue funcionando con la base nueva, porque las columnas son opcionales.

## 2. Base `sg_organizations` (dueño: `svc-organizations`)

Roles de base de datos, como en R1: `sg_organizations_migrator` (dueño del esquema, solo para migraciones) y
`sg_organizations_app` (lectura y escritura de datos, sin DDL). En las tablas de solo inserción, la aplicación
puede insertar y leer, pero no actualizar ni borrar.

### Relaciones

```mermaid
erDiagram
    pais ||--o{ pais_zona_horaria : tiene
    pais ||--o{ division : contiene
    division ||--o{ ciudad : contiene
    catalogo_version ||--o{ division : origina
    ciudad ||--o{ empresa : ubica
    ciudad ||--o{ establecimiento : ubica
    empresa ||--o{ establecimiento : tiene
    empresa ||--o{ miembro : agrupa
    empresa ||--o{ invitacion : emite
    expediente ||--o{ verificacion : registra
```

`expediente` (esquema `proveedores`) guarda `empresa_id` sin clave foránea, porque `empresa` está en otro esquema.
Los dos se crean en la misma transacción.

### Esquema `organizacion`: catálogo

| Tabla | Columnas | Reglas |
|---|---|---|
| `catalogo_version` | `id`, `pais_codigo`, `fuente`, `titulo`, `fecha_corte` (date), `url`, `archivo_sha256`, `cargado_en` | Ecuador: INEC, CGE 2026, corte 2025-12-31 |
| `pais` | `codigo` PK (`char(2)`), `clave_nombre`, `clave_division` (`provincia`, `departamento` o `estado`), `clave_identificacion` (`ruc`), `habilitado` | Las claves apuntan a los archivos de idioma (FR-003, FR-036). Solo `EC` habilitado (RN-022) |
| `pais_zona_horaria` | `pais_codigo` FK, `zona` (IANA) | PK `(pais_codigo, zona)`. EC: `America/Guayaquil`, `Pacific/Galapagos` |
| `division` | `pais_codigo` FK, `codigo`, `nombre_oficial`, `nombre`, `zona_horaria_propuesta`, `catalogo_version_id` FK, `vigente` | PK `(pais_codigo, codigo)`. La zona propuesta debe estar en `pais_zona_horaria` |
| `ciudad` | `pais_codigo`, `codigo`, `division_codigo`, `nombre_oficial`, `nombre`, `cabecera_nombre_oficial`, `cabecera_nombre`, `catalogo_version_id` FK, `vigente` | PK `(pais_codigo, codigo)`. FK `(pais_codigo, division_codigo)` → `division`. `cabecera_nombre_oficial` y `cabecera_nombre` (`text`, obligatorias): cabecera cantonal, para buscar y mostrar la ciudad (FR-004; research §2). Se guarda el código de la ciudad, nunca la cabecera |

- Carga inicial: migración de datos generada desde `packages/geo/data/ec.json`, con 24 provincias y 222 cantones,
  cada cantón con su cabecera cantonal. El código `90` ("Zona en estudio") no se carga.
- **Permisos**: la aplicación (`sg_organizations_app`) solo **lee** las cinco tablas del catálogo; las cargan y
  cambian únicamente las migraciones, con `sg_organizations_migrator` (revisión del 2026-12-24).
- Lo que deja de existir en un clasificador nuevo se marca `vigente = false`, nunca se borra.

### Esquema `organizacion`: empresas

**`empresa`**

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | |
| `razon_social_cifrada` | `bytea` | 2 a 300 caracteres antes de cifrar |
| `pais_codigo` | `char(2)` | Debe ser un país habilitado |
| `tipo_contribuyente` | enum | `PERSONA_NATURAL`, `EXTRANJERO_SIN_CEDULA`, `SOCIEDAD_PRIVADA`, `ENTIDAD_PUBLICA` (research §4) |
| `identificacion_cifrada` | `bytea` | RUC sin espacios ni guiones |
| `identificacion_indice` | `bytea` | HMAC-SHA-256 de `pais_codigo:ruc` |
| `division_codigo`, `ciudad_codigo` | `varchar(8)` | FK compuesta → `ciudad` (con `pais_codigo`) |
| `direccion_cifrada` | `bytea` | 5 a 300 caracteres antes de cifrar |
| `version` | `integer` | Sube con cada corrección; conflicto si no coincide |
| `creada_por` | `uuid` | `usuario_id` de identidad |
| `creada_en`, `actualizada_en` | `timestamptz` | |

- `UNIQUE (pais_codigo, identificacion_indice)`: FR-013 y SC-003.
- Todos los RUC se cifran, de cualquier tipo (research §5).

**`establecimiento`**

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | |
| `empresa_id` | `uuid` FK → `empresa` | |
| `nombre` | `varchar(120)` | |
| `pais_codigo`, `division_codigo`, `ciudad_codigo` | | FK compuesta → `ciudad` |
| `direccion_cifrada` | `bytea` | 5 a 300 caracteres antes de cifrar. Se cifra como la de la empresa, porque puede ser un domicilio (FR-033). Qué se publica se decide en R3 |
| `zona_horaria` | `varchar(64)` | Debe estar en `pais_zona_horaria` del país (FR-026) |
| `activo` | `boolean` | Desactivar no borra (FR-027, RN-013); se puede volver a `true` (reactivar) sin cambiar los demás datos |
| `version`, `creado_en`, `actualizado_en`, `actualizado_por` | | |

**`miembro`**

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | |
| `empresa_id` | `uuid` FK → `empresa` | |
| `usuario_id` | `uuid` | Sin FK: la cuenta está en `svc-identity` |
| `papel` | enum | `ADMINISTRADORA` o `MIEMBRO` |
| `desde` | `timestamptz` | |
| `hasta` | `timestamptz` null | Vacío mientras pertenece |
| `motivo_fin` | enum null | `RETIRADO` o `SALIO` |
| `finalizado_por` | `uuid` null | |
| `version` | `integer` | Para cambios de papel concurrentes |

- `UNIQUE (empresa_id, usuario_id) WHERE hasta IS NULL`: una persona pertenece una sola vez a la vez. Después de
  salir puede volver con otra invitación, en una fila nueva.
- Al menos una administradora activa por empresa: se garantiza en el servicio con un candado sobre la fila de la
  empresa (research §9).

**`invitacion`**

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | |
| `empresa_id` | `uuid` FK → `empresa` | |
| `token_hash` | `bytea` UNIQUE | SHA-256 del valor del enlace. El valor nunca se guarda (research §7) |
| `papel` | enum | Papel ofrecido |
| `creada_por` | `uuid` | |
| `creada_en`, `vence_en` | `timestamptz` | `vence_en = creada_en + 7 días` |
| `estado` | enum | `PENDIENTE`, `ACEPTADA`, `RECHAZADA` o `CANCELADA` |
| `resuelta_en` | `timestamptz` null | |
| `resuelta_por` | `uuid` null | Quien aceptó, rechazó o canceló. En la cancelación automática, quien hizo el retiro o el cambio de papel, o la propia creadora si salió |

Índice `(empresa_id, creada_por) WHERE estado = 'PENDIENTE'`, para cancelar rápido las invitaciones de una
administradora.

Estados:

```text
PENDIENTE ──aceptar──► ACEPTADA
    │ ├──rechazar──► RECHAZADA
    │ ├──cancelar (administradora)──► CANCELADA
    │ └──su creadora deja de administrar──► CANCELADA (automática, FR-046)
    └── vence_en ≤ ahora ──► se muestra como VENCIDA (estado derivado; ya no se puede aceptar)
```

Aceptar, rechazar y cancelar a mano son una sola sentencia condicionada a `estado = 'PENDIENTE' AND vence_en >
now()`. La cancelación automática se hace en la transacción del retiro, la salida o el cambio de papel, con la fila
de la empresa bloqueada, y cambia todas las `PENDIENTE` de esa creadora en esa empresa. Crear una invitación
toma el mismo candado y comprueba que su creadora sigue siendo administradora (research §9).

### Esquema `organizacion`: límites y actividad

| Tabla | Columnas | Reglas |
|---|---|---|
| `limite_origen` | `accion`, `origen_hash`, `ventana_inicio`, `cantidad` | Igual que en R1. Acción `VER_INVITACION`: 30 cada 15 minutos |
| `intento_limitado` | `id`, `usuario_id`, `accion` (`REGISTRO_EMPRESA`, `CORRECCION_RUC`), `ocurrido_en` | Índice `(usuario_id, accion, ocurrido_en)`. Máximo 5 en 24 horas, con candado por `(usuario, accion)` (research §8) |
| `registro_actividad` | `id`, `tipo`, `actor_usuario_id`, `empresa_id`, `objeto_id`, `motivo`, `ocurrido_en`, `correlacion_id`, `detalle` (jsonb sin datos personales) | Solo inserción (FR-032, RN-014) |

Tipos de actividad: `EMPRESA_REGISTRADA`, `EMPRESA_CORREGIDA`, `RUC_CORREGIDO`, `ESTABLECIMIENTO_REGISTRADO`,
`ESTABLECIMIENTO_CORREGIDO`, `ESTABLECIMIENTO_DESACTIVADO`, `ESTABLECIMIENTO_REACTIVADO`, `INVITACION_CREADA`,
`INVITACION_CANCELADA`, `INVITACION_ACEPTADA`, `INVITACION_RECHAZADA`, `ACCESO_RETIRADO`, `PAPEL_CAMBIADO`,
`MIEMBRO_SALIO`, `VERIFICACION_CAMBIADA`, `LIMITE_ALCANZADO`.

`INVITACION_CANCELADA` lleva en `motivo` `CANCELADA_POR_ADMINISTRADORA` o `CREADORA_DEJO_DE_ADMINISTRAR`
(FR-046); en el segundo caso, `objeto_id` es la invitación y `detalle` indica qué la causó (`ACCESO_RETIRADO`,
`MIEMBRO_SALIO` o `PAPEL_CAMBIADO`).

### Esquema `proveedores`: verificación

| Tabla | Columnas | Reglas |
|---|---|---|
| `expediente` | `id`, `empresa_id` (UNIQUE, sin FK), `estado` (`PENDIENTE`, `VERIFICADA`, `RECHAZADA`), `actualizado_en` | Uno por empresa. En R2 solo se usa `PENDIENTE` |
| `verificacion` | `id`, `expediente_id` FK, `estado`, `responsable_tipo` (`SISTEMA` o `USUARIO`), `responsable_usuario_id` null, `motivo`, `ocurrido_en` | Solo inserción: el historial no se sobrescribe (FR-030) |

- Al registrar la empresa: expediente `PENDIENTE` y verificación `('PENDIENTE', 'SISTEMA', 'COMPROBACIONES_AUTOMATICAS_SUPERADAS')`.
- Al corregir el RUC (FR-043): expediente `PENDIENTE` y verificación `('PENDIENTE', 'USUARIO', <administradora>,
  'RUC_CORREGIDO')`, aunque ya estuviera pendiente.
- `VERIFICADA` y `RECHAZADA`, y quién los asigna, llegan en R3.

### Migraciones de `svc-organizations`

| Migración | Contenido |
|---|---|
| `20261225100100_esquemas` | Esquemas `organizacion` y `proveedores`, roles y permisos |
| `20261225100200_catalogo` | Tablas de catálogo |
| `20261225100300_catalogo_ecuador_inec_2026` | Datos de Ecuador desde `packages/geo` (generada una vez y no se edita) |
| `20261225100400_empresas` | `empresa`, `establecimiento`, `miembro` e `invitacion` |
| `20261225100500_limites_y_actividad` | `limite_origen`, `intento_limitado` y `registro_actividad` |
| `20261225100600_verificacion` | `expediente` y `verificacion` |

## 3. Validaciones (comunes a la web y los servicios, en `packages/contracts`)

| Dato | Regla |
|---|---|
| País | Un código habilitado de `packages/geo` |
| División y ciudad | Que existan, estén vigentes y la ciudad pertenezca a la división. Para la persona son opcionales; para la empresa y el establecimiento, obligatorias |
| Tipo de contribuyente | Obligatorio; uno de los cuatro de `empresa.tipo_contribuyente` |
| RUC | 13 dígitos tras quitar espacios y guiones; reglas por tipo declarado de research §4. Persona natural con cédula: tercer dígito del `0` al `6` y módulo 10 siempre: coeficientes 2,1,2,1,2,1,2,1,2 sobre los 9 primeros dígitos, restar 9 a los productos mayores que 9, sumar, y el décimo dígito debe ser `(10 − suma mod 10) mod 10`. Entidad pública: tercer dígito `6`, sin verificador. Sociedad privada y extranjero sin cédula: tercer dígito `9`, sin verificador |
| Razón social | 2 a 300 caracteres, sin espacios al inicio ni al final |
| Dirección (empresa y establecimiento) | 5 a 300 caracteres; se guarda cifrada |
| Nombre del establecimiento | 2 a 120 caracteres |
| Zona horaria | Una de las del país |
| Papel | `ADMINISTRADORA` o `MIEMBRO` |
