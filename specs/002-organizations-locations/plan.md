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
`@radix-ui/react-popover` 1.4.1 (research §13). No hay dependencias nuevas en el servidor

**Storage**: PostgreSQL 17. Base nueva `sg_organizations` (esquemas `organizacion` y `proveedores`) y cambios en
`sg_identity` (`identidad`). Redis no se usa

**Testing**: Vitest 5 (unitarias), Testcontainers 12 con PostgreSQL real (integración y concurrencia), Playwright
con axe (recorridos y accesibilidad)

**Target Platform**: contenedores Docker en Debian 13; navegadores actuales de teléfono y computador

**Project Type**: aplicación web en monorepo Nx + pnpm

**Performance Goals**: 95 % de las búsquedas en listas en menos de 1 s (SC-005), sin consultar al servidor;
operaciones habituales con p95 menor a 2 s (RNF-004), con una llamada interna a `svc-identity` por petición privada

**Constraints**: 256 MB para `svc-organizations` (valor inicial de la constitución; no usa Argon2). VM 1:
gateway 64 MB + `svc-identity` 256 MB + `svc-organizations` 256 MB, dentro de los 4 GB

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
| V. Seguridad | ✅ | La sesión la valida `svc-identity` en cada petición; permisos por papel en el servidor; RUC, razón social y dirección cifrados; token de invitación solo como hash; token de servicio en `/run/secrets`; TLS hacia el usuario y hacia la VM 3 |
| VI. Pruebas | ✅ | Cada criterio tiene prueba; concurrencia para SC-003, SC-011 y SC-015; prueba de que el token no aparece en los registros |
| VII. Contratos | ✅ | [organizations-api.yaml](./contracts/organizations-api.yaml) e [identity-api-r2.yaml](./contracts/identity-api-r2.yaml); Zod en `packages/contracts`. Cambio compatible en identidad (1.1.0). Sin eventos, no hace falta outbox |
| VIII. Varios países | ✅ | País ISO 3166-1, zonas IANA, nombre de la división y de la identificación fiscal por país en archivos de idioma; agregar un país es agregar datos (SC-008) |
| IX. Privacidad | ✅ | Finalidad de cada dato en spec.md; aviso 0.2 con constancia; cifrado del RUC; registros sin datos personales; consulta de datos ajenos auditada en identidad; derecho a ver y corregir la ubicación y los datos de la empresa |

Revisión después del diseño: sin incumplimientos.

### Controles de nivel 2 de OWASP ASVS pendientes

Se revisarán con los capítulos de autorización, comunicación entre servicios y registro, en la revisión de
seguridad del módulo (como T073 en R1). Ya se conocen estos:

| Tema | Situación | Cuándo se resuelve |
|---|---|---|
| Autenticación entre servicios | Token estático por servicio en `/run/secrets`, sin TLS mutuo dentro de la VM 1 | Antes de aceptar usuarios reales, o al separar servicios en varias VM |
| Rotación de claves de cifrado | Igual que R1 (ADR 0003): el formato guarda la versión, pero no hay herramienta para volver a cifrar | Antes de aceptar usuarios reales |
| Límite por origen en varias instancias | Igual que R1 §8: exacto con una instancia | Al escalar a varias instancias |

### Pendientes externos

- **Código de provincia `30` y módulo 10 de la cédula**: se aceptan sin una fuente oficial publicada (research
  §4). Confirmar con el Registro Civil o el SRI antes de aceptar usuarios reales.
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
    ├── features/account/        # + ubicación en registro, completar país, "para mí / mi empresa"
    ├── features/companies/      # empresas, establecimientos, equipo y verificación
    ├── features/invitations/    # /invitacion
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

1. **Crear**: valor aleatorio de 256 bits; se guarda su SHA-256; se devuelve el enlace con el valor en el
   fragmento, una sola vez y con `Cache-Control: no-store`.
2. **Vista previa**: límite por origen; buscar por hash; si no está pendiente y vigente, 404 sin datos; si lo
   está, razón social, papel y nombre de quien invita (pedido a identidad con finalidad `INVITATION_PREVIEW`).
3. **Aceptar**: con sesión; si ya pertenece, 409 y la invitación sigue pendiente; si no, en una transacción, la
   sentencia condicionada que la marca `ACEPTADA` y crea el miembro. Si la sentencia no cambia ninguna fila, otra
   persona ganó: 404.

### Cambios en el equipo

Retirar, cambiar papel y salir: transacción que bloquea la fila de la empresa, cuenta las administradoras
activas, rechaza con 409 `LAST_ADMINISTRATOR` si quedaría ninguna y aplica el cambio. El miembro no se borra: se
cierra con `hasta` y `motivo_fin`. El efecto es inmediato, porque cada petición vuelve a leer la pertenencia.

### Ubicación en `svc-identity`

- **Registro**: exige `location.country`; valida con `packages/geo`; guarda las columnas nuevas en la misma
  transacción del registro; exige el aviso 0.2.
- **Cuentas de R1**: `GET /me` devuelve `countryRequired: true`. La web lleva a `/cuenta/ubicacion`. El servidor
  responde 403 `COUNTRY_REQUIRED` en el resto de operaciones privadas. `PUT /me/location` guarda el país y la
  constancia del aviso 0.2 en una transacción.

## Pantallas

Se usan los estilos y componentes actuales (research §13). El diseño nuevo se integrará después.

| Ruta | Contenido | Historia |
|---|---|---|
| `/registro` | Se agregan país, provincia y ciudad, y el aviso 0.2 | 1 |
| `/cuenta/ubicacion` | Completar o corregir la ubicación; muestra el aviso 0.2 si falta el país | 1 |
| `/bienvenida` | "Para mí" o "Para mi empresa", al terminar el registro | 2 |
| `/empresas` | Empresas de la persona y selector; "Registrar empresa" | 2 y 4 |
| `/empresas/nueva` | Formulario de empresa | 2 |
| `/empresas/:id` | Datos, corrección (administradora) y estado de verificación | 2 y 5 |
| `/empresas/:id/establecimientos` | Lista, registro, corrección y desactivación | 3 |
| `/empresas/:id/equipo` | Equipo, invitaciones, papeles, retiro y salida | 4 |
| `/invitacion` | Lee el valor del fragmento, lo borra de la barra, muestra la vista previa y permite aceptar o rechazar | 4 |

La empresa con la que se trabaja va en la ruta (`:id`); el servidor no guarda una "empresa activa".

## Orden de construcción

1. **Requisito previo**: T081 corregida y probada en `svc-identity` (rama `001-user-accounts`) e incorporada a
   esta rama. Sin T081 no se extrae `OriginLimitService` ni se usa en las invitaciones.
2. **Base**: `packages/service-kit` (las pruebas de `svc-identity` siguen pasando sin cambios), `packages/geo` con
   el import del INEC, base `sg_organizations`, `svc-organizations` con `/health`, gateway y `compose`.
3. **Historia 1**: ubicación en identidad, aviso 0.2, completar el país en cuentas de R1. **Primera
   demostración**.
4. **API interna de identidad**: verificación de sesión y nombres auditados.
5. **Historias 2 y 5**: registro y corrección de empresa, RUC, límites, verificación pendiente.
6. **Historia 3**: establecimientos.
7. **Historia 4**: invitaciones, equipo, papeles y salida.
8. **Cierre**: revisión ASVS del módulo, ADR del servicio nuevo y de la API interna, despliegue en la VM 1 y
   medición de memoria.

## Complexity Tracking

| Decisión | Por qué hace falta | Alternativa más simple descartada |
|---|---|---|
| Servicio nuevo en R2 | La constitución asigna `organizacion` y `proveedores` a `svc-organizations` | Ponerlo en `svc-identity`: contradice la tabla de dueños y obliga a migrar datos después |
| API interna en `svc-identity` | Sin ella, `svc-organizations` tendría que leer la base de identidad o copiar nombres y correos | `auth_request` en Nginx: el servicio tendría que confiar en un encabezado |
| `packages/service-kit` | La constitución prohíbe importar código de otro servicio | Copiar archivos: dos versiones de T081 que divergen |
