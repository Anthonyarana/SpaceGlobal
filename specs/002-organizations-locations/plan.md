# Implementation Plan: Organizaciones y ubicación

**Branch**: `002-organizations-locations` | **Date**: 2026-12-24 | **Spec**: [spec.md](./spec.md)

## Summary

La persona indica su país y, si quiere, su provincia y su ciudad. Puede registrar empresas, invitar a su equipo y
registrar establecimientos. Se crea el segundo servicio, `svc-organizations` (NestJS), con su base
`sg_organizations` y los esquemas `organizacion` y `proveedores`, como asignan la constitución y el documento de
arquitectura. `svc-identity` guarda la ubicación de la persona, publica la versión 0.2 del aviso de privacidad y
abre una API interna para validar sesiones y entregar nombres y correos. Las provincias y cantones salen del
Clasificador Geográfico Estadístico 2026 del INEC. Las piezas comunes de R1 pasan a `packages/service-kit`, después
de corregir T081.

## Technical Context

**Language/Version**: TypeScript 6.0.x sobre Node.js 24 LTS (igual que R1)

**Primary Dependencies**: NestJS 12.7, Prisma 7.10.1, Zod 4.6; React 19.3, Vite 8.4, React Router 8, TanStack
Query 5, React Hook Form 7, Tailwind CSS 4, shadcn/ui, i18next. Nuevas en la web: `cmdk` 1.1.1 y
`@radix-ui/react-popover` 1.4.1 (research §13). No hay dependencias nuevas en el servidor. Solo de desarrollo:
`read-excel-file` 9.3.25 para el import del INEC, en lugar de `xlsx` (research §2)

**Storage**: PostgreSQL 17. Base nueva `sg_organizations` (esquemas `organizacion` y `proveedores`) y cambios en
`sg_identity` (`identidad`). Redis no se usa

**Testing**: Vitest 5 (unitarias), Testcontainers 12 con PostgreSQL real (integración y concurrencia), Playwright
con axe (recorridos y accesibilidad)

**Target Platform**: contenedores Docker en Debian 13; navegadores actuales de teléfono y computador

**Project Type**: aplicación web en monorepo Nx + pnpm

**Performance Goals**: 95 % de las búsquedas en listas en menos de 1 s (SC-005), sin consultar al servidor;
operaciones habituales con p95 menor a 2 s (RNF-004), con una llamada interna a `svc-identity` por petición privada

**Constraints**: 256 MB para `svc-organizations` (valor inicial de la constitución; no usa Argon2) y **384 MB
para `svc-identity`**, por encima del valor inicial, con la justificación de "Límites de memoria". VM 1: gateway
64 MB + `svc-identity` 384 MB + `svc-organizations` 256 MB = 704 MB, dentro de los 4 GB

**Scale/Scope**: 5 historias; 1 servicio nuevo; 14 tablas nuevas (12 en `organizacion`, 2 en `proveedores`) y 3
columnas nuevas en `identidad.usuario`; 19 operaciones en `svc-organizations` (con `/health`), 1 nueva y 2
cambiadas en la API pública de identidad, y 2 internas; 9 pantallas nuevas o cambiadas; 24 provincias y 222
cantones

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Estado | Cómo se cumple |
|---|---|---|
| I. Especificación primero | ✅ | Spec aclarada y aprobada para plan, con CU-O-003, CU-O-004, RF, RN y RNF citados |
| II. Módulos pequeños | ✅ | Un servicio nuevo, porque la constitución le asigna estos esquemas. Sin Redis, eventos ni documentos. `packages/service-kit` se crea porque el segundo servicio lo necesita |
| III. Un solo dueño | ✅ | `organizacion` y `proveedores` solo en `svc-organizations`; la ubicación y los datos personales de la persona, en `svc-identity`. Sin lecturas entre bases: la API interna entrega nombres y valida sesiones. Sin FK entre esquemas (`expediente.empresa_id`) |
| IV. PostgreSQL decide | ✅ | RUC único por restricción, invitación de un solo uso con `UPDATE` condicionado, al menos una administradora con candado de fila y límites en PostgreSQL |
| V. Seguridad | ✅ | La sesión la valida `svc-identity` en cada petición; permisos por papel en el servidor; RUC, razón social y direcciones de empresa y establecimiento cifradas; token de invitación solo como hash y, en el navegador, solo en `sessionStorage` de la pestaña; las invitaciones de quien deja de administrar se cancelan en la misma transacción; token de servicio en `/run/secrets`; TLS hacia el usuario y hacia la VM 3 |
| VI. Pruebas | ✅ | Cada criterio tiene prueba; concurrencia para SC-003, SC-011, SC-015 y SC-017 (crear una invitación mientras se retira a su creadora); recorrido completo del enlace durante el registro (SC-018); prueba de que el token no aparece en los registros ni en `localStorage` |
| VII. Contratos | ✅ | [organizations-api.yaml](./contracts/organizations-api.yaml) e [identity-api-r2.yaml](./contracts/identity-api-r2.yaml); Zod en `packages/contracts`. Cambio compatible en identidad (1.1.0). Sin eventos, no hace falta outbox |
| VIII. Varios países | ✅ | País ISO 3166-1, zonas IANA, nombre de la división y de la identificación fiscal por país en archivos de idioma; agregar un país es agregar datos (SC-008) |
| IX. Privacidad | ✅ | Finalidad de cada dato en spec.md; aviso 0.2 con constancia; cifrado del RUC y de las direcciones de empresa y establecimiento; registros sin datos personales; consulta de datos ajenos auditada en identidad; derecho a ver y corregir la ubicación y los datos de la empresa |

Revisión después del diseño: sin incumplimientos. La única excepción a una restricción técnica es el límite de
memoria de `svc-identity`, justificado abajo como exige la constitución.

### Límites de memoria

| Servicio | Límite | Motivo |
|---|---|---|
| `gateway` | 64 MB | Igual que en R1 |
| `svc-identity` | **384 MB** (antes 256 MB) | Ver abajo |
| `svc-organizations` | 256 MB | Valor inicial de la constitución. No usa Argon2 |

**Justificación de los 384 MB de `svc-identity`** (constitución, "Restricciones técnicas": superar 256 MB
requiere justificación en `plan.md`):

- En la medición de R1 ([ADR 0004](../../docs/adr/0004-medicion-memoria-y-acceso.md)), con el límite de 256 MiB
  y sin intercambio, el servicio llegó a **237 MiB (93 %)** tras la carga acumulada, con un pico de memoria
  residente (`VmHWM`) de 247 MiB. El ADR no dio por bueno el límite y propuso subirlo a 320-384 MB.
- En R2 la carga aumenta: `svc-identity` valida la sesión de **cada petición privada de `svc-organizations`**
  (`/internal/sessions/verify`) y entrega nombres y correos del equipo (`/internal/users/display`), además de
  su propio tráfico y de Argon2id (hasta 4 cálculos simultáneos de 19 MiB).
- Se elige el extremo alto, 384 MB, porque a la carga medida se suma la nueva y en R1 no se midió con ella. La
  VM 1 lo permite: 704 MB entre los tres contenedores de aplicación, de 4 GB.
- `memswap_limit` se sube igual, para seguir sin intercambio.
- **Al cierre del módulo se vuelve a medir `svc-identity` y `svc-organizations`** con la misma prueba de R1 más
  el recorrido de empresas e invitaciones, y el resultado se anota en un ADR nuevo. Si alguno supera el 85 % de
  su límite, el límite no se da por bueno y se revisa antes de aceptar usuarios reales.

### Controles de nivel 2 de OWASP ASVS pendientes

Se revisarán con los capítulos de autorización, comunicación entre servicios y registro, en la revisión de
seguridad del módulo (como T073 en R1). Ya se conocen estos:

| Tema | Situación | Cuándo se resuelve |
|---|---|---|
| Autenticación entre servicios | Token estático por servicio en `/run/secrets`, sin TLS mutuo dentro de la VM 1 | Antes de aceptar usuarios reales, o al separar servicios en varias VM |
| Rotación de claves de cifrado | Igual que R1 (ADR 0003): el formato guarda la versión, pero no hay herramienta para volver a cifrar | Antes de aceptar usuarios reales |
| Límite por origen en varias instancias | Igual que R1 §8: exacto con una instancia | Al escalar a varias instancias |

### Pendientes externos

- **Código de provincia `30`, tercer dígito `6` en cédulas y módulo 10 de la cédula**: se aceptan sin una fuente
  oficial publicada (research §4). Confirmar con el Registro Civil o el SRI antes de aceptar usuarios reales.
- **Geolocalización (RF-O-003)**: pasa a R3 (ROADMAP.md).

## Project Structure

### Documentation (this feature)

```text
specs/002-organizations-locations/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── organizations-api.yaml   # API pública de svc-organizations
│   └── identity-api-r2.yaml     # cambios y API interna de svc-identity
├── checklists/
└── tasks.md                     # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
apps/
├── gateway/nginx.conf           # + upstream svc_organizations y /api/organizations/
├── svc-identity/
│   ├── src/
│   │   ├── accounts/            # + ubicación en registro y en "Mi cuenta"; COUNTRY_REQUIRED
│   │   ├── consents/            # + aviso 0.2 y constancia al completar el país
│   │   ├── internal/            # NUEVO: puerto 3001, sesiones y nombres para otros servicios
│   │   └── infrastructure/      # pasa a importar de packages/service-kit
│   └── prisma/
│       ├── legal/es/privacidad-0.1.md   # texto anterior, sin cambios
│       ├── legal/es/privacidad.md       # versión 0.2
│       └── migrations/20261225000100_ubicacion_usuario, 20261225000200_privacidad_0_2
├── svc-organizations/           # NUEVO, misma estructura que svc-identity
│   ├── src/
│   │   ├── companies/           # registro, corrección y RUC
│   │   ├── establishments/
│   │   ├── team/                # miembros, papeles, salida
│   │   ├── invitations/
│   │   ├── verification/        # esquema proveedores
│   │   ├── catalog/             # países, divisiones y ciudades
│   │   ├── identity-client/     # cliente de la API interna de svc-identity
│   │   ├── activity/
│   │   └── infrastructure/      # Prisma, configuración y limpieza diaria
│   ├── prisma/                  # esquema y migraciones de sg_organizations
│   ├── test/                    # integración y concurrencia
│   └── Dockerfile
└── web/src/
    ├── components/forms/        # campos movidos desde features/account, sin cambiar su aspecto
    ├── components/ui/           # + command.tsx y popover.tsx de shadcn/ui
    ├── features/location/       # listas dependientes con búsqueda
    ├── features/account/        # + ubicación en registro, completar país, "¿Qué quieres hacer primero?"
    ├── features/companies/      # empresas, establecimientos, equipo y verificación
    ├── features/invitations/    # /invitacion y el valor pendiente en sessionStorage
    └── locales/es/              # + location.json y companies.json
packages/
├── contracts/                   # + esquemas Zod de ubicación, RUC, empresa, invitación
├── geo/                         # NUEVO: catálogo generado desde el INEC, con su fuente y huella
└── service-kit/                 # NUEVO: piezas comunes extraídas de svc-identity
scripts/geo/import-inec-dpa.ts   # NUEVO: genera packages/geo/data/ec.json
infrastructure/postgres/         # + base sg_organizations y sus roles
compose.yaml, compose.vm.yaml    # + svc-organizations y su migrador
```

**Structure Decision**: `svc-organizations` copia la estructura probada de `svc-identity`. Lo que comparten se
importa de `packages/`, nunca de otro servicio (principio III).

## Diseño de las operaciones críticas

### Petición privada en `svc-organizations`

1. Comprobar el encabezado `Origin` si la operación cambia datos.
2. Leer la cookie `__Host-sg_session` y llamar a `POST /internal/sessions/verify`. Sin sesión, 401; con
   `countryRequired`, 403 `COUNTRY_REQUIRED`; si identidad no responde, 503.
3. Cargar la pertenencia vigente de la persona a la empresa. Si no pertenece, 404 (no se revela si la empresa
   existe). Si su papel no alcanza, 403 `FORBIDDEN_ROLE` (tabla de FR-023).

### Registro de empresa

1. Validar formato y estructura del RUC según el tipo declarado (research §4). Un error aquí no cuenta.
2. Límite por cuenta: candado `(usuario, REGISTRO_EMPRESA)`, contar los intentos de las últimas 24 horas e
   insertar el nuevo si hay menos de 5; si no, 429 con `Retry-After`, sin mirar el RUC.
3. Cifrar razón social, RUC y dirección y calcular la huella del RUC.
4. En **una sola transacción**: empresa, miembro administradora, expediente `PENDIENTE`, primera verificación y
   registro de actividad. Si la huella ya existe en el país, la restricción única rechaza la segunda empresa
   aunque lleguen a la vez (409; el intento sí cuenta).

### Corrección del RUC

Igual que el registro, con la acción `CORRECCION_RUC` y la `version` de la empresa. En la misma transacción, el
expediente vuelve a `PENDIENTE` y se agrega una verificación con motivo `RUC_CORREGIDO` (FR-043).

### Invitación

1. **Crear**: en una transacción que **bloquea la fila de la empresa** (`SELECT ... FOR UPDATE`, el mismo candado
   que los cambios del equipo), se vuelve a leer la pertenencia de quien crea; si ya no es administradora
   activa, 403 `FORBIDDEN_ROLE` (o 404 si ya no pertenece) y no se crea nada. Si lo es: valor aleatorio de 256
   bits; se guarda su SHA-256; se devuelve el enlace con el valor en el fragmento, una sola vez y con
   `Cache-Control: no-store`. Con el candado, una invitación no puede colarse durante el retiro de su creadora
   (FR-046).
2. **Vista previa**: límite por origen; buscar por hash; si no está pendiente y vigente, 404 sin datos; si lo
   está, razón social, papel y nombre de quien invita (pedido a identidad con finalidad `INVITATION_PREVIEW`).
3. **Aceptar**: con sesión; si ya pertenece, 409 y la invitación sigue pendiente; si no, en una transacción, la
   sentencia condicionada que la marca `ACEPTADA` y crea el miembro. Si la sentencia no cambia ninguna fila, otra
   persona ganó: 404.

### Cambios en el equipo

Retirar, cambiar papel y salir: transacción que bloquea la fila de la empresa, cuenta las administradoras
activas, rechaza con 409 `LAST_ADMINISTRATOR` si quedaría ninguna y aplica el cambio. El miembro no se borra: se
cierra con `hasta` y `motivo_fin`. El efecto es inmediato, porque cada petición vuelve a leer la pertenencia.

Si la persona afectada era administradora y deja de serlo (retiro, salida o cambio a miembro), **en la misma
transacción** se cancelan todas las invitaciones pendientes que ella creó en esa empresa
(`UPDATE invitacion SET estado = 'CANCELADA' ... WHERE empresa_id = ? AND creada_por = ? AND estado =
'PENDIENTE'`), con `resuelta_por` igual a quien hizo el cambio, y se registra un `INVITACION_CANCELADA` por cada
una con motivo `CREADORA_DEJO_DE_ADMINISTRAR` (FR-046). Como crear una invitación toma el mismo candado, o la
creación termina antes y el retiro la cancela, o el retiro termina antes y la creación se rechaza. Una aceptación
que llega a la vez no necesita el candado: la sentencia condicionada sobre la fila de la invitación y la
cancelación se ordenan entre sí, y si gana la cancelación la aceptación no cambia ninguna fila (404).

**Prueba de concurrencia (SC-017)**: 20 repeticiones en las que una administradora crea invitaciones mientras otra
le retira el acceso, le cambia el papel o ella sale. Al final no queda ninguna invitación `PENDIENTE` creada por
alguien sin papel de administradora vigente; y la persona retirada, con su propia sesión, recibe 404
`INVITATION_NOT_AVAILABLE` al ver y al aceptar cada enlace que creó, sin volver a pertenecer.

### Enlace de invitación en el navegador (FR-047)

1. `/invitacion` lee el valor del fragmento (`#t=`), lo guarda en `sessionStorage` (clave
   `sg.invitation.token`, solo en esa pestaña) y lo borra de la barra con `history.replaceState`.
2. Mientras la persona recarga, inicia sesión, crea su cuenta o completa su país, el valor sigue en esa pestaña.
   Al terminar cada uno de esos pasos, la web comprueba si hay un valor guardado y vuelve a `/invitacion`, que lo
   lee de `sessionStorage`. La ruta de regreso no lleva el valor: va sin consulta ni fragmento.
3. Se borra al **aceptar**, al **rechazar**, al **cerrar sesión** (antes de llamar a `DELETE /sessions/current`)
   y cuando la vista previa o la aceptación responden 404 `INVITATION_NOT_AVAILABLE` o 400.
4. **Nunca** se guarda en `localStorage`, en cookies, en la URL (ruta, consulta o fragmento después de leerlo) ni
   en los registros: no se escribe en la consola, y los informes de error de la web lo omiten.
5. `sessionStorage` no pasa a otras pestañas ni ventanas abiertas aparte. Duplicar la pestaña copia el valor;
   se acepta, porque sigue siendo el mismo navegador y se borra igual al aceptar, rechazar o cerrar sesión.

**Prueba del recorrido completo (SC-018)** en Playwright: abrir el enlace sin sesión → comprobar que la barra ya
no tiene el fragmento → recargar → crear la cuenta (y, en otra variante, iniciar sesión con una cuenta de R1 y
completar el país) → volver solo a la invitación → aceptar. En cada paso se comprueba que el valor está en
`sessionStorage` y nunca en `localStorage`, cookies ni `location.href`; tras aceptar, ya no está en
`sessionStorage`. Variantes: rechazar, cerrar sesión a mitad del recorrido y un enlace no válido; en las tres, el
valor desaparece. Una pestaña nueva no lo tiene. Al final se busca el valor en los registros del gateway y de los
dos servicios, sin resultados.

### Establecimientos

- La dirección se guarda cifrada (`direccion_cifrada`), con la misma clave y el mismo formato que la de la
  empresa (research §5), porque puede ser un domicilio (FR-033). Qué se muestra al público se decide en R3.
- `PATCH .../establishments/{id}` con `active: false` desactiva y con `active: true` reactiva, con la `version`
  vigente. Cada uno registra `ESTABLECIMIENTO_DESACTIVADO` o `ESTABLECIMIENTO_REACTIVADO`. Reactivar conserva los
  datos (FR-027). Pruebas: desactivar y reactivar, permiso del miembro, conflicto de `version` y registro de
  actividad.

### Ubicación en `svc-identity`

- **Registro**: exige `location.country`; valida con `packages/geo`; guarda las columnas nuevas en la misma
  transacción del registro; exige el aviso 0.2.
- **Cuentas de R1**: `GET /me` devuelve `countryRequired: true`. La web lleva a `/cuenta/ubicacion`. El servidor
  responde 403 `COUNTRY_REQUIRED` en el resto de operaciones privadas. `PUT /me/location` guarda el país y la
  constancia del aviso 0.2 en una transacción.

## Pantallas

Se usan los estilos y componentes actuales (research §13).

**Diseño actual (provisional, `apps/web/src/index.css`)**: un solo tema claro, letra Plus Jakarta Sans, esquinas de
6 a 20 px y siluetas al cargar. El color sale de variables, así que el diseño final se cambia en un solo lugar.

| Uso | Color |
|---|---|
| Fondo y texto | `#ffffff` y `#10242b` |
| Principal (botones, foco) | petróleo `#0b5f6b` |
| Portada y acceso | celeste `#a3dde5`, con texto `#07323b` |
| Elegido y cierre | petróleo oscuro `#0a3a44` |
| Fondos suaves | `#ddeff1` y `#f3f9fa` |
| Errores | `#b3261e` |
| Solo "hora ociosa" | amarillo `#ffcb2e` (nunca en botones ni texto) |

En pantalla se dice "negocio" y las rutas de la tabla son `/negocios…`.

| Ruta | Contenido | Historia |
|---|---|---|
| `/registro` | Se agregan país, provincia y ciudad, y el aviso 0.2 | 1 |
| `/cuenta/ubicacion` | Completar o corregir la ubicación; muestra el aviso 0.2 si falta el país | 1 |
| `/bienvenida` | "Para mí" o "Para mi empresa", al terminar el registro | 2 |
| `/empresas` | Empresas de la persona y selector; "Registrar empresa" | 2 y 4 |
| `/empresas/nueva` | Formulario de empresa | 2 |
| `/empresas/:id` | Datos, corrección (administradora) y estado de verificación | 2 y 5 |
| `/empresas/:id/establecimientos` | Lista, registro, corrección, desactivación y reactivación | 3 |
| `/empresas/:id/equipo` | Equipo, invitaciones, papeles, retiro y salida | 4 |
| `/invitacion` | Lee el valor del fragmento, lo guarda en `sessionStorage` y lo borra de la barra, muestra la vista previa y permite aceptar o rechazar; si no hay sesión, lleva a entrar o crear la cuenta y vuelve | 4 |

La empresa con la que se trabaja va en la ruta (`:id`); el servidor no guarda una "empresa activa".

## Orden de construcción

1. **Requisito previo**: T081 corregida y probada en `svc-identity` (rama `001-user-accounts`) e incorporada a
   esta rama. Sin T081 no se extrae `OriginLimitService` ni se usa en las invitaciones.
2. **Base**: `packages/service-kit` (las pruebas de `svc-identity` siguen pasando sin cambios), `packages/geo` con
   el import del INEC, base `sg_organizations`, `svc-organizations` con `/health`, gateway y `compose`, con
   `svc-identity` a 384 MB (`mem_limit` y `memswap_limit`) en `compose.yaml` y `compose.vm.yaml`.
3. **Historia 1**: ubicación en identidad, aviso 0.2, completar el país en cuentas de R1. **Primera
   demostración**.
4. **API interna de identidad**: verificación de sesión y nombres auditados.
5. **Historias 2 y 5**: registro y corrección de empresa, RUC, límites, verificación pendiente.
6. **Historia 3**: establecimientos.
7. **Historia 4**: invitaciones, equipo, papeles y salida, con la cancelación de las invitaciones de quien deja
   de administrar y el enlace en `sessionStorage` durante el registro.
8. **Cierre**: revisión ASVS del módulo, ADR del servicio nuevo y de la API interna, despliegue en la VM 1 y
   **nueva medición de memoria de `svc-identity` (384 MB) y `svc-organizations` (256 MB)**, anotada en un ADR
   (ver "Límites de memoria").

## Complexity Tracking

| Decisión | Por qué hace falta | Alternativa más simple descartada |
|---|---|---|
| Servicio nuevo en R2 | La constitución asigna `organizacion` y `proveedores` a `svc-organizations` | Ponerlo en `svc-identity`: contradice la tabla de dueños y obliga a migrar datos después |
| API interna en `svc-identity` | Sin ella, `svc-organizations` tendría que leer la base de identidad o copiar nombres y correos | `auth_request` en Nginx: el servicio tendría que confiar en un encabezado |
| `packages/service-kit` | La constitución prohíbe importar código de otro servicio | Copiar archivos: dos versiones de T081 que divergen |
| `svc-identity` a 384 MB | Llegó al 93 % de 256 MB en R1 y ahora valida la sesión de cada petición de `svc-organizations` | Mantener 256 MB: sin margen ante la carga nueva (ADR 0004) |
