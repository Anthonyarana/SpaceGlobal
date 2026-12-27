# Implementation Plan: Cuentas de usuario

**Branch**: `001-user-accounts` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

## Summary

Registro, acceso, bloqueo y corrección de datos propios. Se construye el primer
servicio, `svc-identity` (NestJS), con su base en PostgreSQL, y las primeras pantallas de `apps/web` (React).
Nginx sirve la web y dirige `/api/identity/` al servicio. El módulo deja también montada la base común del
proyecto: monorepo, Docker, pruebas e integración continua.

## Technical Context

**Language/Version**: TypeScript 6.0.x sobre Node.js 24 LTS

**Primary Dependencies**: NestJS 12.7, Prisma 7.10.1, Zod 4.6, `argon2` 0.45; React 19.3, Vite 8.4,
React Router 8, TanStack Query 5, React Hook Form 7, Tailwind CSS 4, shadcn/ui, i18next

**Storage**: PostgreSQL 17, base `sg_identity`, esquema `identidad`. Redis no se usa en este módulo

**Testing**: Vitest 5 (unitarias), Testcontainers 12 con PostgreSQL real (integración), Playwright con axe
(recorridos y accesibilidad)

**Target Platform**: contenedores Docker en Debian 13; navegadores actuales de teléfono y computador

**Project Type**: aplicación web en monorepo Nx + pnpm

**Performance Goals**: 95 % de los accesos en menos de 2 s (SC-002)

**Constraints**: 256 MB para `svc-identity` y 64 MB para el gateway; VM 1 de 4 GB; máximo 4 cálculos de
Argon2id simultáneos

**Scale/Scope**: 4 historias, 9 tablas, 10 operaciones de API y 4 pantallas

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Estado | Cómo se cumple |
|---|---|---|
| I. Especificación primero | ✅ | La especificación está aclarada y cita sus CU, RF, RN y RNF |
| II. Módulos pequeños | ✅ | Sin Redis, eventos, monitoreo ni aplicación de administración todavía |
| III. Un solo dueño | ✅ | `identidad` pertenece solo a `svc-identity`; Nx impide importar entre servicios |
| IV. PostgreSQL decide | ✅ | Correo único, bloqueo, sesiones y límites se resuelven en PostgreSQL |
| V. Seguridad | ✅ | Argon2id, sesiones revocables, TLS y secretos fuera de Git |
| VI. Pruebas | ✅ | Cada criterio tiene prueba; hay pruebas de concurrencia para SC-003 y SC-004 |
| VII. Contratos | ✅ | [identity-api.yaml](./contracts/identity-api.yaml) y Zod. Sin eventos, no hace falta outbox |
| VIII. Varios países | ✅ | Idioma y zona horaria por usuario; textos en archivos de idioma |
| IX. Privacidad | ✅ | Reglas 1 a 8 cubiertas. Las reglas 9 a 12 se exigen antes de usuarios reales |

Revisión después del diseño: sin incumplimientos.

### Controles de nivel 2 de OWASP ASVS pendientes

Detectados al revisar los capítulos de autenticación y sesiones. La revisión completa se hace antes de
aceptar usuarios reales.

| Control | Situación | Cuándo se resuelve |
|---|---|---|
| 6.3.3 Segundo factor obligatorio | No existe todavía | En R5, opcional y por correo; excepción aceptada |
| 6.2.12 Contraseñas filtradas | Solo se revisa una lista local de contraseñas comunes | Antes de aceptar usuarios reales |
| 7.3.1 Cierre por inactividad | Solo hay un límite de 7 días | Antes de aceptar usuarios reales |
| 7.4.5 y 7.5.2 Administrar sesiones abiertas | No se listan ni se cierran una por una | Con CU-O-002 |

## Project Structure

### Documentation (this feature)

```text
specs/001-user-accounts/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/identity-api.yaml
├── checklists/
└── tasks.md                     # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
apps/
├── gateway/                     # Nginx: sirve la web, TLS y rutas
│   ├── nginx.conf
│   └── Dockerfile
├── svc-identity/
│   ├── src/
│   │   ├── accounts/            # registro y datos propios
│   │   ├── sessions/            # acceso, cierre y bloqueo
│   │   ├── consents/            # textos legales y consentimientos
│   │   ├── activity/            # registro de actividad
│   │   ├── health/
│   │   ├── infrastructure/
│   │   │   ├── crypto/          # Argon2id, AES-GCM y huellas
│   │   │   ├── http/            # validación Zod, errores y correlación
│   │   │   └── persistence/     # Prisma
│   │   ├── app.module.ts
│   │   └── main.ts
│   ├── prisma/                  # esquema y migraciones
│   ├── test/                    # integración y concurrencia
│   └── Dockerfile
└── web/
    └── src/
        ├── features/account/    # registro, acceso y mi cuenta
        ├── components/ui/       # shadcn/ui
        ├── locales/es/
        └── main.tsx
packages/
├── contracts/                   # esquemas Zod compartidos
└── config/                      # TypeScript y ESLint
infrastructure/postgres/         # creación de base y roles
tests/e2e/                       # Playwright
.github/workflows/ci.yml
compose.yaml                     # entorno local completo
compose.vm.yaml                  # VM 1, con PostgreSQL en la VM 3
```

**Structure Decision**: monorepo de la constitución, creando solo lo que este módulo usa. `packages/ui`,
`apps/admin`, `infrastructure/redis` e `infrastructure/monitoring` se crean cuando hagan falta.

## Diseño de las operaciones críticas

### Registro

1. Comprobar el límite por origen y validar los datos.
2. Calcular el hash de la contraseña, cifrar los datos personales y calcular la huella del correo.
3. En **una sola transacción**: usuario, credencial, rol, consentimientos, registro de actividad y sesión.
4. Si la huella ya existe, la restricción única rechaza la segunda cuenta aunque lleguen a la vez.

### Acceso

1. Comprobar el límite por origen.
2. Buscar por la huella del correo. Si no existe, hacer un cálculo equivalente y responder igual.
3. Reservar el intento con una sola actualización en PostgreSQL. Si la cuenta está bloqueada, rechazar.
4. Verificar la contraseña.
5. Si es correcta: contador a cero, desbloquear y abrir sesión.

### Cambio de correo o contraseña

Exige la contraseña actual. Todo se guarda en una transacción. Al cambiar la contraseña
se revocan las demás sesiones.

## Pantallas

| Ruta | Contenido |
|---|---|
| `/registro` | Datos, mayoría de edad y ventana de términos con el aviso de privacidad |
| `/terminos` | Los textos legales vigentes, con o sin sesión |
| `/entrar` | Correo y contraseña |
| `/cuenta` | Datos propios, consentimientos y cierre de sesión |
| `/cuenta/seguridad` | Cambio de contraseña y de correo |

## Orden de construcción

1. Base: monorepo, `compose.yaml`, base de datos, `/health`, Nginx y CI.
2. Historias 1 y 2: registrarse, entrar y salir. **Primera demostración**.
3. Historia 3: bloqueo y límites.
4. Historia 4: ver y corregir datos.
5. Despliegue en las tres máquinas virtuales y medición de memoria.

## Complexity Tracking

Sin incumplimientos que justificar.
