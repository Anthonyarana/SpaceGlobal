# Data Model: Cuentas de usuario

- **Base de datos**: `sg_identity` · **Esquema**: `identidad` · **Dueño**: `svc-identity`
- Los identificadores son `uuid` y las fechas `timestamptz`.
- El sufijo `_cifrado` indica AES-256-GCM. `_indice` y `_hash` son huellas que no se pueden revertir.

## Cambios frente al modelo del documento de arquitectura

| Tabla | Estado | Cambio |
|---|---|---|
| `usuario` | Se modifica | Nombre, correo y teléfono cifrados; huella del correo; fecha de confirmación |
| `credencial` | Igual | — |
| `sesion` | Se modifica | Se agrega `token_hash` |
| `rol`, `usuario_rol` | Igual | — |
| `permiso`, `rol_permiso` | No se crean | Llegan con CU-O-002 |
| `documento_legal`, `consentimiento` | **Nuevas** | Principio IX |
| `registro_actividad`, `limite_origen` | **Nuevas** | FR-027 y FR-017 |
| `limite_cuenta` | **Nueva** (2026-12-24) | FR-031. Migración `20261224000100_limite_cuenta` |

## Relaciones

```mermaid
erDiagram
    usuario ||--|| credencial : tiene
    usuario ||--o{ sesion : abre
    usuario ||--o{ usuario_rol : recibe
    rol ||--o{ usuario_rol : asigna
    usuario ||--o{ consentimiento : registra
    documento_legal ||--o{ consentimiento : respalda
    usuario |o--o{ registro_actividad : origina
    usuario ||--o{ limite_cuenta : limita
```

## Tablas

### usuario

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `nombre_cifrado` | bytea | Obligatorio. Original: 2 a 200 caracteres |
| `correo_cifrado` | bytea | Obligatorio. Original: máximo 254 caracteres |
| `correo_indice` | bytea | Obligatorio, **único**. Huella del correo sin espacios y en minúsculas |
| `telefono_cifrado` | bytea | Opcional. Original en formato E.164 |
| `correo_confirmado_en` | timestamptz | Nulo hasta R5 |
| `tipo_usuario` | varchar(20) | `EXTERNO` en este módulo |
| `idioma_preferido` | varchar(35) | BCP 47. Inicial: `es-EC` |
| `zona_horaria` | varchar(80) | IANA. Inicial: `America/Guayaquil` |
| `estado` | varchar(24) | `ACTIVO` o `SUSPENDIDO` |
| `creado_en`, `actualizado_en` | timestamptz | Obligatorios |
| `version` | integer | Aumenta con cada cambio; evita sobrescribir cambios ajenos |

### credencial

| Columna | Tipo | Reglas |
|---|---|---|
| `usuario_id` | uuid | PK y FK a `usuario` |
| `hash_contrasena` | varchar(255) | Argon2id con sal incluida |
| `algoritmo` | varchar(20) | `argon2id` |
| `intentos_fallidos` | smallint | Entre 0 y 5 |
| `bloqueado_hasta` | timestamptz | Nulo si no está bloqueada |
| `actualizado_en` | timestamptz | Obligatorio |

### sesion

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `usuario_id` | uuid | FK a `usuario` |
| `token_hash` | bytea | Obligatorio, único. SHA-256 del valor de la cookie |
| `creada_en` | timestamptz | Obligatorio |
| `expira_en` | timestamptz | `creada_en` + 7 días. No se prolonga |
| `ip` | inet | Opcional. Dato personal; nunca se muestra a otros usuarios |
| `agente_usuario` | varchar(255) | Opcional |
| `revocada_en` | timestamptz | Nulo mientras está vigente |

### rol

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `codigo` | varchar(20) | Obligatorio, único |
| `nombre` | varchar(120) | Obligatorio |
| `nivel` | varchar(12) | `OPERATIVO`, `TACTICO` o `ESTRATEGICO` |
| `descripcion` | text | Opcional |

La migración crea un solo rol: código `CLIENTE`, nombre `Cliente`, nivel `OPERATIVO`.

### usuario_rol

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `usuario_id` | uuid | FK a `usuario` |
| `rol_id` | uuid | FK a `rol` |
| `organizacion_id` | uuid | Opcional. ID de otro servicio, sin FK |
| `pais_codigo` | char(2) | Opcional. ISO 3166-1, sin FK |
| `region_codigo` | varchar(10) | Opcional, sin FK |
| `vigente_desde` | timestamptz | Obligatorio |
| `vigente_hasta` | timestamptz | Opcional; posterior a `vigente_desde` |
| `asignado_por` | uuid | Obligatorio. En el registro es el mismo usuario |

Cada cuenta nueva recibe una fila con el rol `CLIENTE`, sin organización, país ni región.

### documento_legal

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `tipo` | varchar(20) | `TERMINOS`, `PRIVACIDAD` o `MAYORIA_EDAD` |
| `version` | varchar(20) | Única junto con `tipo` e `idioma` |
| `idioma` | varchar(35) | BCP 47 |
| `contenido` | text | Texto completo mostrado |
| `es_borrador` | boolean | Verdadero hasta la revisión legal |
| `vigente_desde` | timestamptz | Obligatorio |

Un texto publicado no se modifica: se crea otra versión.

### consentimiento

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `usuario_id` | uuid | FK a `usuario` |
| `documento_id` | uuid | FK a `documento_legal` |
| `accion` | varchar(12) | `ACEPTADO` o `INFORMADO` |
| `ocurrido_en` | timestamptz | Obligatorio |

Solo se agregan filas. El estado actual es la fila más reciente de cada tipo.

### registro_actividad

| Columna | Tipo | Reglas |
|---|---|---|
| `id` | uuid | PK |
| `usuario_id` | uuid | FK opcional; nulo si el correo no existe |
| `actor_id` | uuid | Quién hizo la acción; nulo si no se conoce |
| `accion` | varchar(40) | Por ejemplo `CUENTA_CREADA`, `ACCESO_FALLIDO`, `CUENTA_BLOQUEADA` |
| `motivo` | varchar(80) | Código, no texto libre |
| `campos` | text[] | Nombres de los campos cambiados, **nunca sus valores** |
| `correlacion_id` | uuid | Une el registro con la petición |
| `ocurrido_en` | timestamptz | Obligatorio |

### limite_origen

| Columna | Tipo | Reglas |
|---|---|---|
| `origen_hash` | bytea | PK compuesta. Huella con clave de la dirección de red |
| `accion` | varchar(20) | PK compuesta. `ACCESO_FALLIDO` o `REGISTRO` |
| `ventana_inicio` | timestamptz | PK compuesta |
| `cantidad` | integer | Mayor que cero |

### limite_cuenta

Contador por cuenta y ventana fija, para operaciones que no deben repetirse sin límite aunque la persona tenga
sesión (FR-031). Cada intento cuenta con cualquier resultado y no se devuelve.

| Columna | Tipo | Reglas |
|---|---|---|
| `usuario_id` | uuid | PK compuesta. FK a `usuario` |
| `accion` | varchar(20) | PK compuesta. `CAMBIO_CORREO` |
| `ventana_inicio` | timestamptz | PK compuesta. Ventana de una hora |
| `cantidad` | integer | Mayor que cero. Como máximo 5 |

## Estados

**Bloqueo**

```mermaid
stateDiagram-v2
    [*] --> Disponible
    Disponible --> Disponible: fallos 1 a 4
    Disponible --> Bloqueada: quinto fallo seguido
    Bloqueada --> Disponible: pasan 15 minutos (contador a 0)
    Disponible --> Disponible: acceso completo (contador a 0)
```

**Acceso**

```mermaid
stateDiagram-v2
    [*] --> Contrasena
    Contrasena --> SesionAbierta: correcta y cuenta sin bloqueo
    SesionAbierta --> [*]: cierre, 7 días o cambio de contraseña en otro dispositivo
```

## Permisos en PostgreSQL

| Rol | Puede |
|---|---|
| `sg_identity_migrator` | Crear y modificar tablas. Solo se usa al desplegar |
| `sg_identity_app` | Leer, insertar y modificar. En `consentimiento`, `registro_actividad` y `documento_legal`, no puede modificar ni borrar |

## Limpieza

Las filas vencidas de `limite_origen` y `limite_cuenta` se borran cada día. El plazo de conservación de
`sesion` y `registro_actividad` se define antes de aceptar usuarios reales (principio IX, regla 10).
