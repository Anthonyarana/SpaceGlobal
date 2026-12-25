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
    usuario ||--|| credencial : "tiene"
    usuario ||--o{ sesion : "abre"
    usuario ||--o{ usuario_rol : "recibe"
    rol ||--o{ usuario_rol : "se asigna en"
    usuario ||--o{ consentimiento : "registra"
    documento_legal ||--o{ consentimiento : "respalda"
    usuario |o--o{ registro_actividad : "afecta"
    usuario ||--o{ limite_cuenta : "limita"

    usuario {
        uuid id PK
        bytea nombre_cifrado "AES-256-GCM"
        bytea correo_cifrado "AES-256-GCM"
        bytea correo_indice UK "HMAC del correo"
        bytea telefono_cifrado "opcional"
        timestamptz correo_confirmado_en "nulo hasta R5"
        varchar tipo_usuario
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
    documento_legal {
        uuid id PK
        varchar tipo "TERMINOS, PRIVACIDAD, MAYORIA_EDAD"
        varchar version
        varchar idioma
        text contenido
        boolean es_borrador
        timestamptz vigente_desde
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

## Las 10 tablas

| Tabla | Para qué | Requisitos | Quién escribe |
|---|---|---|---|
| `usuario` | La persona, con sus datos personales cifrados | FR-001, FR-002, FR-018, FR-019, FR-025 | Registro, corrección de datos, cambio de correo |
| `credencial` | Hash de la contraseña, intentos fallidos y bloqueo | FR-003, FR-015, FR-016, FR-024 | Registro, acceso, cambio de contraseña |
| `sesion` | Una sesión por dispositivo; solo el hash del valor de la cookie | FR-011 a FR-014, FR-021 | Acceso, cierre, cambio de contraseña |
| `rol` | Tipos de usuario; por ahora solo `CLIENTE` | FR-008 | Migraciones |
| `usuario_rol` | Roles asignados, con vigencia | FR-008 | Registro |
| `documento_legal` | Cada versión de los textos legales, una sola vez | FR-005, FR-006, FR-026 | Migraciones |
| `consentimiento` | Qué versión aceptó o conoció cada persona, y cuándo | FR-005, FR-006, FR-026 | Registro |
| `registro_actividad` | Hechos importantes de la cuenta, sin datos legibles | FR-027 | Todas las operaciones |
| `limite_origen` | Contadores por dirección de red y ventana fija | FR-017 | Registro y acceso; limpieza diaria |
| `limite_cuenta` | Contadores por cuenta y ventana fija | FR-031 | Cambio de correo; limpieza diaria |

## Restricciones que decide PostgreSQL

- Correo único por su huella (`usuario_correo_indice_key`), también con registros simultáneos.
- Sesión de 7 días exactos (`expira_en = creada_en + 7 días`) y valor de cookie de 32 bytes.
- `intentos_fallidos` entre 0 y 5; hash con formato Argon2id.
- `consentimiento` y `registro_actividad`: el servicio solo puede insertar y leer (no modificar ni borrar).
- `documento_legal`: el servicio solo puede leer; los textos se publican con migraciones.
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

Una migración aplicada no se edita: cada cambio va en una migración nueva.

## Limpieza y conservación

- `limite_origen` y `limite_cuenta`: las ventanas terminadas se borran cada día (`cleanup.service.ts`, T076).
- `sesion` y `registro_actividad`: **sin plazo de conservación definido todavía**; crecen sin límite. Hay que
  definirlo antes de aceptar usuarios reales (constitución, principio IX, regla 10).
