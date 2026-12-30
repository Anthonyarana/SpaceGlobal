# Base de datos de svc-identity: esquema `identidad`

- **Base**: `sg_identity` · **Esquema**: `identidad` · **Dueño**: `svc-identity` (ningún otro servicio la lee ni
  la escribe: constitución, principio II)
- **Fuente de verdad**: `apps/svc-identity/prisma/schema.prisma` y `apps/svc-identity/prisma/migrations/`. Las
  reglas de cada columna están en `specs/001-user-accounts/data-model.md`.
- **Actualizado**: 2026-12-24 (T075), con las columnas leídas de la base local tras aplicar todas las migraciones.

> tasks.md (T075) hablaba de **9 tablas**. Son **10**: el 2026-12-24 se agregó `limite_cuenta` para FR-031
> (migración `20261224000100_limite_cuenta`).

## Diagrama entidad-relación

```mermaid
erDiagram
    rol ||--o{ rol_permiso : "permite"
    permiso ||--o{ rol_permiso : "se da en"
    usuario ||--|| credencial : "tiene"
    usuario ||--o{ sesion : "abre"
    usuario ||--o{ activacion_cuenta : "se activa con"
    usuario ||--o{ usuario_rol : "recibe"
    rol ||--o{ usuario_rol : "se asigna en"
    usuario ||--o{ consentimiento : "registra"
    documento_legal ||--o{ consentimiento : "respalda"
    usuario ||--o{ borrador_legal : "escribe"
    usuario |o--o{ documento_legal : "publica"
    usuario |o--o{ registro_actividad : "afecta"
    usuario ||--o{ limite_cuenta : "limita"

    usuario {
        uuid id PK
        bytea nombre_cifrado "AES-256-GCM"
        bytea correo_cifrado "AES-256-GCM"
        bytea correo_indice UK "HMAC del correo"
        bytea telefono_cifrado "opcional"
        timestamptz correo_confirmado_en "nulo hasta R5"
        varchar tipo_usuario "EXTERNO o INTERNO"
        varchar idioma_preferido
        varchar zona_horaria
        varchar estado "ACTIVO o SUSPENDIDO"
        timestamptz creado_en
        timestamptz actualizado_en
        integer version "control de cambios simultáneos"
        char pais_codigo
        varchar division_codigo
        varchar ciudad_codigo
    }
    credencial {
        uuid usuario_id PK, FK
        varchar hash_contrasena "Argon2id"
        varchar algoritmo
        smallint intentos_fallidos "0 a 5"
        timestamptz bloqueado_hasta
        timestamptz invalidada_en
        timestamptz actualizado_en
    }
    sesion {
        uuid id PK
        uuid usuario_id FK
        bytea token_hash UK "SHA-256"
        timestamptz creada_en
        timestamptz expira_en "creada_en + 7 días"
        inet ip
        varchar agente_usuario
        timestamptz revocada_en
    }
    rol {
        uuid id PK
        varchar codigo UK
        varchar nombre
        varchar nivel
        text descripcion
        boolean activo "desactivado no se asigna"
        integer version
    }
    usuario_rol {
        uuid id PK
        uuid usuario_id FK
        uuid rol_id FK
        uuid organizacion_id
        char pais_codigo
        varchar region_codigo
        timestamptz vigente_desde
        timestamptz vigente_hasta
        uuid asignado_por
    }
    activacion_cuenta {
        uuid id PK
        uuid usuario_id FK
        bytea token_hash UK "SHA-256 del enlace"
        uuid creada_por "nulo desde el comando"
        timestamptz creada_en
        timestamptz vence_en
        timestamptz usada_en
        timestamptz anulada_en
    }
    permiso {
        uuid id PK
        varchar codigo UK
        text descripcion
        boolean reservado "solo del administrador general"
    }
    rol_permiso {
        uuid rol_id PK, FK
        uuid permiso_id PK, FK
    }
    documento_legal {
        uuid id PK
        varchar tipo "TERMINOS, PRIVACIDAD, MAYORIA_EDAD"
        varchar version
        varchar idioma
        text contenido
        boolean es_borrador
        timestamptz vigente_desde
        uuid publicado_por FK "nulo si entró por migración"
        timestamptz publicado_en
    }
    borrador_legal {
        varchar tipo PK "TERMINOS o PRIVACIDAD"
        varchar idioma PK
        text contenido
        integer version
        uuid actualizado_por FK
        timestamptz actualizado_en
    }
    consentimiento {
        uuid id PK
        uuid usuario_id FK
        uuid documento_id FK
        varchar accion "ACEPTADO o INFORMADO"
        timestamptz ocurrido_en
    }
    registro_actividad {
        uuid id PK
        uuid usuario_id FK "nulo si el correo no existe"
        uuid actor_id
        varchar accion
        varchar motivo "código"
        varchar_array campos "nombres, nunca valores"
        uuid correlacion_id
        timestamptz ocurrido_en
    }
    limite_origen {
        bytea origen_hash PK "HMAC de la dirección de red"
        varchar accion PK "ACCESO_FALLIDO o REGISTRO"
        timestamptz ventana_inicio PK
        integer cantidad
    }
    limite_cuenta {
        uuid usuario_id PK, FK
        varchar accion PK "CAMBIO_CORREO"
        timestamptz ventana_inicio PK
        integer cantidad "máximo 5"
    }
```

`limite_origen` no tiene relación con otras tablas a propósito: guarda una huella de la dirección de red, no una
persona.

## Las 14 tablas

| Tabla | Para qué | Requisitos | Quién escribe |
|---|---|---|---|
| `usuario` | La persona, con sus datos personales cifrados | FR-001, FR-002, FR-018, FR-019, FR-025 | Registro, corrección de datos, cambio de correo |
| `credencial` | Hash de la contraseña, intentos fallidos y bloqueo | FR-003, FR-015, FR-016, FR-024 | Registro, acceso, cambio de contraseña |
| `sesion` | Una sesión por dispositivo; solo el hash del valor de la cookie | FR-011 a FR-014, FR-021 | Acceso, cierre, cambio de contraseña |
| `activacion_cuenta` | Enlaces de activación de cuentas internas; solo su huella | 003 FR-009 | Comando del primer administrador, activación, limpieza |
| `rol` | `CLIENTE` y los roles internos, con su nivel | FR-008; 003 FR-001, FR-033 | Migraciones y, los internos, el panel |
| `usuario_rol` | Roles asignados, con vigencia | FR-008 | Registro |
| `documento_legal` | Cada versión de los textos legales, una sola vez | FR-005, FR-006, FR-026; 003 FR-040 | Migraciones y el panel |
| `borrador_legal` | Texto sin publicar de los términos o del aviso | 003 FR-039 | El panel |
| `consentimiento` | Qué versión aceptó o conoció cada persona, y cuándo | FR-005, FR-006, FR-026; 003 FR-041 | Registro y aceptación al entrar |
| `registro_actividad` | Hechos importantes de la cuenta, sin datos legibles | FR-027 | Todas las operaciones |
| `limite_origen` | Contadores por dirección de red y ventana fija | FR-017 | Registro y acceso; limpieza diaria |
| `limite_cuenta` | Contadores por cuenta y ventana fija | FR-031 | Cambio de correo; limpieza diaria |

## Restricciones que decide PostgreSQL

- Correo único por su huella (`usuario_correo_indice_key`), también con registros simultáneos.
- Sesión de 168 horas exactas para un cliente y de 8 para una cuenta interna y valor de cookie de 32 bytes.
- `intentos_fallidos` entre 0 y 5; hash con formato Argon2id.
- `consentimiento` y `registro_actividad`: el servicio solo puede insertar y leer (no modificar ni borrar).
- `documento_legal`: el servicio lee e inserta (términos y aviso, con autor y fecha). Nadie cambia ni borra una versión,
  ni una constancia de `consentimiento`: lo impiden disparadores, también al superusuario.
- `cantidad > 0` en los dos límites; las acciones permitidas están fijadas con `CHECK`.

## Cambios de R2

Tres columnas nuevas en `identidad.usuario`, opcionales: las cuentas anteriores las completan al entrar.

| Columna | Tipo | Regla |
|---|---|---|
| `pais_codigo` | `char(2)` | País (ISO 3166-1). Vacío solo en cuentas creadas antes de R2 |
| `division_codigo` | `varchar(8)` | Provincia; solo con país |
| `ciudad_codigo` | `varchar(8)` | Ciudad; solo con provincia |

No tienen clave foránea: el catálogo es de `svc-organizations` y el servicio valida con `packages/geo`. Además,
`registro_actividad` tiene `detalle` (jsonb sin datos personales) y registra `UBICACION_ACTUALIZADA` y
`DATOS_PERSONALES_CONSULTADOS` (cada consulta de la API interna, ver
[ADR 0006](../adr/0006-api-interna-identidad.md)).

## Cambios de R2B (fase 1)

| Tabla | Cambio |
|---|---|
| `permiso` | Nueva: `id`, `codigo` único, `descripcion`. El servicio solo la lee |
| `rol_permiso` | Nueva: `rol_id`, `permiso_id`. El servicio solo la lee |
| `rol` | Tres roles internos (abajo) |
| `usuario` | `tipo_usuario` admite `INTERNO` y no se puede cambiar después |
| `usuario_rol` | `CLIENTE` solo para clientes; los demás roles, solo para internos |
| `sesion` | 8 horas para una cuenta interna, 168 para una de cliente |

| Permiso | `ADMIN_GENERAL` | `AGENTE_PROVEEDOR` | `GERENTE_PROVEEDOR` |
|---|---|---|---|
| Nivel | Operativo | Operativo | Táctico |
| `CUENTAS_ADMINISTRAR` (cuentas internas y roles) | Sí | | |
| `HISTORIAL_VER` | Sí | | |
| `CLIENTES_BLOQUEAR` | Sí | | |
| `NEGOCIOS_VER` | | Sí | Sí |
| `DOCUMENTOS_REVISAR` | | Sí | |
| `NEGOCIOS_DECIDIR` | | | Sí |

Los permisos de una persona son la suma de los de sus roles vigentes (`vigente_hasta` vacío) y se calculan en
cada petición. Quitar un rol pone la fecha de fin; no borra nada.

## Cambios de R2B (fase 2)

- `activacion_cuenta`: un solo enlace sin usar ni anular por cuenta (índice único parcial), 48 horas exactas, nunca usado
  y anulado a la vez, y solo para cuentas internas. El servicio inserta, lee, borra las viejas (30 días después de
  vencer) y solo puede cambiar `usada_en` y `anulada_en`.
- `limite_origen` admite la acción `ACTIVACION`.
- `registro_actividad` usa `CUENTA_INTERNA_CREADA`, `ENLACE_DE_ACTIVACION_GENERADO` y `CUENTA_ACTIVADA`.

## Cambios de R2B (fase 3)

- `credencial.invalidada_en`: con fecha, esa contraseña no sirve hasta elegir otra con un enlace de activación.
- `usuario_rol.vigente_hasta`: la pone la base al quitar un rol; vigente es la fila sin fecha de fin. Nada se borra.
- `usuario.estado = 'SUSPENDIDO'`: cuenta interna desactivada.
- `registro_actividad` usa `ROL_ASIGNADO`, `ROL_RETIRADO`, `CUENTA_DESACTIVADA`, `CUENTA_REACTIVADA` y
  `DATOS_PERSONALES_CONSULTADOS` (lista de cuentas, con la cantidad en `detalle`).

## Cambios de R2B (fase 3B)

| Tabla | Cambio |
|---|---|
| `rol` | `activo` y `version`. El servicio inserta y cambia nombre, nivel, descripción, `activo` y `version`; no borra |
| `permiso` | `reservado`: solo del administrador general. Nuevo `ROLES_ADMINISTRAR` |
| `rol_permiso` | El servicio agrega y quita filas |

Disparadores (valen también para el superusuario): `rol_protegido` (`ADMIN_GENERAL` y `CLIENTE` no cambian, ningún rol
se borra ni cambia de código), `rol_nombre_unico`, `rol_permiso_protegido` y `usuario_rol_activo`. `registro_actividad`
usa `ROL_CREADO`, `ROL_CAMBIADO`, `ROL_DESACTIVADO` y `ROL_REACTIVADO`, con el código del rol como motivo.

## Cambios de R2B (fase 6B)

| Tabla | Cambio |
|---|---|
| `borrador_legal` | Nueva: un borrador por tipo e idioma. Solo términos y aviso, de 1 a 20 000 caracteres |
| `documento_legal` | `publicado_por` y `publicado_en`; el servicio puede insertar |
| `permiso` | Nuevo `TEXTOS_LEGALES_ADMINISTRAR`, reservado al administrador general |

Disparadores: `documento_legal_inmutable`, `consentimiento_inmutable` (y sus `_sin_vaciar`) y
`documento_legal_publicacion`. `es_borrador` significa "pendiente de revisión de un abogado", no "sin publicar".
`registro_actividad` usa `TEXTO_LEGAL_PUBLICADO`, con el tipo y la versión como motivo.

## Cambios de R2B (fase 6)

Sin migración. `usuario.estado = 'SUSPENDIDO'` en una cuenta externa significa **bloqueada** desde el panel; bloquear y
desbloquear suben su `version`. `registro_actividad` usa `CLIENTE_BUSCADO` (sin el correo; con la persona encontrada, si
la hubo), `CLIENTE_BLOQUEADO` (con el motivo de la lista), `CLIENTE_DESBLOQUEADO` y `HISTORIAL_CONSULTADO`.

## Migraciones aplicadas

| Migración | Contenido |
|---|---|
| `20261223000100_esquema_identidad` | Esquema `identidad` |
| `20261223000200_tablas_identidad` | Las 9 primeras tablas |
| `20261223000300_rol_cliente` | Rol `CLIENTE` |
| `20261223000400_restricciones_y_permisos` | `CHECK` y permisos de `sg_identity_app` |
| `20261223000500_sesion_expira_168_horas` | Vencimiento de 168 horas en cualquier zona horaria |
| `20261223000600_textos_legales_borrador` | Textos legales 0.1 |
| `20261223000700_terminos_0_2` | Términos 0.2 |
| `20261224000100_limite_cuenta` | Tabla `limite_cuenta` (FR-031) |
| `20261225000100_ubicacion_usuario` | País, provincia y ciudad de la persona |
| `20261225000200_privacidad_0_2` | Aviso de privacidad 0.2 |
| `20261226000100_actividad_detalle` | Columna `detalle` en `registro_actividad` |
| `20261227000100_roles_y_permisos` | Permisos, roles internos, cuenta `INTERNO` y sesión de 8 horas (R2B) |
| `20261228000100_activacion_cuenta` | Enlaces de activación y su límite por origen (R2B) |
| `20261229000100_cuentas_internas` | Contraseña invalidada por un enlace nuevo (R2B) |
| `20261230000100_roles_desde_el_panel` | Roles creados y cambiados desde el panel (R2B) |
| `20261231000100_privacidad_0_3` | Aviso de privacidad 0.3: documentos del negocio (R2B fase 4) |
| `20270101000100_textos_legales_panel` | Borradores, quién publicó, permiso reservado y versiones inmutables (R2B fase 6B) |
| `20270110000100_privacidad_catalogo` | Aviso de privacidad 0.4: lo que se publica (R3) |
| `20270128000100_privacidad_reservas` | Aviso de privacidad 0.5: lo que pasa al reservar (R4 fase 6B) |
| `20270131000100_privacidad_recibidas` | Aviso de privacidad 0.6: quién ve tus reservas (R4 fase 8) |

Una migración aplicada no se edita: cada cambio va en una migración nueva.

## Limpieza y conservación

- `limite_origen` y `limite_cuenta`: las ventanas terminadas se borran cada día (`cleanup.service.ts`, T076).
- `sesion` y `registro_actividad`: **sin plazo de conservación definido todavía**; crecen sin límite. Hay que
  definirlo antes de aceptar usuarios reales (constitución, principio IX, regla 10).
