# Tasks: Cuentas de usuario

**Input**: documentos de `specs/001-user-accounts/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/identity-api.yaml, quickstart.md

**Tests**: obligatorias por el principio VI de la constitución. Se escriben antes que el código y deben fallar al
principio.

**Organization**: las tareas se agrupan por historia de usuario para poder probar cada una por separado.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: puede hacerse en paralelo; usa archivos distintos y no depende de tareas pendientes.
- **[US1]** a **[US4]**: historia a la que pertenece.
- Las citas `data-model.md: tabla.columna` indican dónde está la regla de cada campo.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: crear el proyecto vacío con sus herramientas.

- [X] T001 Inicializar Git con las ramas `main` y `develop`, y crear `.gitignore`, `.gitattributes`, `.env.example` y `README.md`
- [X] T002 Crear el monorepo con las versiones de research.md §1 en `package.json`, `pnpm-workspace.yaml`, `nx.json` y `tsconfig.base.json`
- [X] T003 [P] Configurar TypeScript estricto y ESLint, con la regla que prohíbe importar entre servicios, en `packages/config/`
- [X] T004 [P] Crear la aplicación NestJS vacía en `apps/svc-identity/src/main.ts` y `apps/svc-identity/src/app.module.ts`
- [X] T005 [P] Crear la aplicación React con Tailwind, shadcn/ui, React Router, TanStack Query e i18next en `apps/web/src/main.tsx`
- [X] T006 [P] Crear la biblioteca de esquemas compartidos en `packages/contracts/src/index.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: la base que necesitan todas las historias.

**⚠️ CRITICAL**: ninguna historia empieza antes de terminar esta fase.

### Entorno y base de datos

- [X] T007 Crear el generador de claves y certificado locales en `scripts/secrets-dev.mjs`, con salida en `.secrets/` (ignorada por Git)
- [X] T008 Crear la base `sg_identity` y los roles `sg_identity_migrator` y `sg_identity_app` en `infrastructure/postgres/init-identity.sh`
- [X] T009 Definir PostgreSQL, migraciones, `svc-identity` y gateway, con límites de memoria y comprobaciones de salud, en `compose.yaml`
- [X] T010 Configurar Prisma y la primera migración con el esquema `identidad` en `apps/svc-identity/prisma/schema.prisma` y `apps/svc-identity/prisma/migrations/`
- [X] T011 Agregar `usuario` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `usuario.id`, data-model.md: `usuario.nombre_cifrado`, data-model.md: `usuario.correo_cifrado`, data-model.md: `usuario.correo_indice`, data-model.md: `usuario.telefono_cifrado`, data-model.md: `usuario.correo_confirmado_en`, data-model.md: `usuario.tipo_usuario`, data-model.md: `usuario.idioma_preferido`, data-model.md: `usuario.zona_horaria`, data-model.md: `usuario.estado`, data-model.md: `usuario.creado_en`, data-model.md: `usuario.actualizado_en`, data-model.md: `usuario.version`
- [X] T012 Agregar `credencial` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `credencial.usuario_id`, data-model.md: `credencial.hash_contrasena`, data-model.md: `credencial.algoritmo`, data-model.md: `credencial.intentos_fallidos`, data-model.md: `credencial.bloqueado_hasta`, data-model.md: `credencial.actualizado_en`
- [X] T013 Agregar `sesion` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `sesion.id`, data-model.md: `sesion.usuario_id`, data-model.md: `sesion.token_hash`, data-model.md: `sesion.creada_en`, data-model.md: `sesion.expira_en`, data-model.md: `sesion.ip`, data-model.md: `sesion.agente_usuario`, data-model.md: `sesion.revocada_en`
- [X] T014 Agregar `rol` y `usuario_rol`, y crear el rol `CLIENTE`, en `apps/svc-identity/prisma/schema.prisma` y su migración
- [X] T015 Agregar `documento_legal` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `documento_legal.id`, data-model.md: `documento_legal.tipo`, data-model.md: `documento_legal.version`, data-model.md: `documento_legal.idioma`, data-model.md: `documento_legal.contenido`, data-model.md: `documento_legal.es_borrador`, data-model.md: `documento_legal.vigente_desde`
- [X] T016 Agregar `consentimiento` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `consentimiento.id`, data-model.md: `consentimiento.usuario_id`, data-model.md: `consentimiento.documento_id`, data-model.md: `consentimiento.accion`, data-model.md: `consentimiento.ocurrido_en`
- [X] T017 Agregar `registro_actividad` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `registro_actividad.id`, data-model.md: `registro_actividad.usuario_id`, data-model.md: `registro_actividad.actor_id`, data-model.md: `registro_actividad.accion`, data-model.md: `registro_actividad.motivo`, data-model.md: `registro_actividad.campos`, data-model.md: `registro_actividad.correlacion_id`, data-model.md: `registro_actividad.ocurrido_en`
- [X] T018 Agregar `limite_origen` a `apps/svc-identity/prisma/schema.prisma` según data-model.md: `limite_origen.origen_hash`, data-model.md: `limite_origen.accion`, data-model.md: `limite_origen.ventana_inicio`, data-model.md: `limite_origen.cantidad`
- [X] T019 Agregar en SQL las restricciones CHECK y los permisos de solo lectura e inserción de data-model.md en `apps/svc-identity/prisma/migrations/`

### Piezas comunes del servicio

- [X] T020 [P] Escribir las pruebas de Argon2id, AES-GCM y huellas en `apps/svc-identity/src/infrastructure/crypto/crypto.spec.ts`
- [X] T021 Implementar el cálculo de contraseñas, con sal distinta y máximo 4 simultáneos (FR-024), en `apps/svc-identity/src/infrastructure/crypto/password-hasher.ts`
- [X] T022 Implementar el cifrado con versión de clave y las huellas en `apps/svc-identity/src/infrastructure/crypto/personal-data-cipher.ts`
- [X] T023 [P] Implementar la conexión a la base en `apps/svc-identity/src/infrastructure/persistence/prisma.service.ts`
- [X] T024 [P] Implementar validación Zod, errores RFC 9457 e identificador de correlación en `apps/svc-identity/src/infrastructure/http/`
- [X] T025 [P] Configurar registros JSON que enmascaran datos personales, con su prueba, en `apps/svc-identity/src/infrastructure/logging/`
- [X] T026 [P] Implementar la comprobación del encabezado `Origin` en `apps/svc-identity/src/infrastructure/http/origin.guard.ts`
- [X] T027 Implementar el registro de actividad (FR-027) en `apps/svc-identity/src/activity/activity.service.ts`
- [X] T028 Implementar la creación y verificación de sesiones de 7 días y la protección de rutas (FR-011, FR-014) en `apps/svc-identity/src/sessions/session.service.ts` y `apps/svc-identity/src/sessions/session.guard.ts`
- [X] T029 [P] Implementar `/health` en `apps/svc-identity/src/health/health.controller.ts`

### Entrada e integración continua

- [X] T030 [P] Crear la imagen del servicio, sin privilegios de administrador, en `apps/svc-identity/Dockerfile`
- [X] T031 [P] Configurar TLS, cabeceras de seguridad, dirección real del cliente y rutas en `apps/gateway/nginx.conf` y `apps/gateway/Dockerfile`
- [X] T032 [P] Preparar PostgreSQL real para las pruebas de integración en `apps/svc-identity/test/setup.ts`
- [X] T033 [P] Preparar Playwright y axe en `tests/e2e/playwright.config.ts`
- [X] T034 [P] Crear la verificación automática (lint, tipos, pruebas, compilación y dependencias) en `.github/workflows/ci.yml`

**Checkpoint**: `docker compose up` levanta todo, `/api/identity/health` responde y CI pasa.

---

## Phase 3: User Story 1 - Crear una cuenta (Priority: P1) 🎯 MVP

**Goal**: una persona nueva se registra y ve "Mi cuenta".

**Independent Test**: registrar a una persona y comprobar que ve sus datos.

### Tests for User Story 1

- [X] T035 [P] [US1] Probar los 4 criterios de aceptación contra el contrato en `apps/svc-identity/test/accounts.create.int-spec.ts`
- [X] T036 [P] [US1] Probar 50 registros simultáneos con el mismo correo desde orígenes distintos (SC-003) en `apps/svc-identity/test/accounts.concurrency.int-spec.ts`
- [X] T037 [P] [US1] Probar que la base y los registros no contienen datos legibles (SC-005) en `apps/svc-identity/test/privacy.int-spec.ts`
- [X] T038 [P] [US1] Probar el registro completo y su accesibilidad (SC-008) en `tests/e2e/register.spec.ts`

### Implementation for User Story 1

- [X] T039 [P] [US1] Definir los esquemas de registro y de datos propios (FR-001 a FR-006) en `packages/contracts/src/identity/account.ts`
- [X] T040 [P] [US1] Implementar la política de contraseñas y la lista de contraseñas comunes (FR-003, FR-004) en `apps/svc-identity/src/accounts/password-policy.ts`
- [X] T041 [P] [US1] Escribir los borradores de textos legales y publicarlos con una migración en `apps/svc-identity/prisma/legal/es/`
- [X] T042 [US1] Implementar la consulta de textos legales y el registro de consentimientos (FR-005, FR-006, FR-026) en `apps/svc-identity/src/consents/`
- [X] T043 [US1] Implementar el límite de 10 registros por hora y origen (FR-017) en `apps/svc-identity/src/infrastructure/http/origin-limit.service.ts`
- [X] T044 [US1] Implementar el acceso a datos de cuentas (FR-002, FR-025) en `apps/svc-identity/src/accounts/accounts.repository.ts`
- [X] T045 [US1] Implementar el registro en una sola transacción, con rol de cliente (FR-008), en `apps/svc-identity/src/accounts/accounts.service.ts`
- [X] T046 [US1] Exponer `POST /accounts`, `GET /legal-documents` y `GET /me` en `apps/svc-identity/src/accounts/accounts.controller.ts`
- [X] T047 [P] [US1] Crear el cliente de la API y el campo de contraseña accesible (FR-030) en `apps/web/src/features/account/api.ts` y `apps/web/src/features/account/password-field.tsx`
- [X] T048 [US1] Crear la pantalla `/registro` (FR-028, FR-029) en `apps/web/src/features/account/register-page.tsx`
- [X] T049 [US1] Crear la pantalla `/cuenta`, solo de lectura, en `apps/web/src/features/account/account-page.tsx`

**Checkpoint**: se puede crear una cuenta desde el navegador.

---

## Phase 4: User Story 2 - Iniciar y cerrar sesión (Priority: P1)

**Goal**: una persona con cuenta entra y sale.

**Independent Test**: entrar, salir y comprobar que `/cuenta` ya no es accesible.

### Tests for User Story 2

- [X] T050 [P] [US2] Probar los 5 criterios, incluidos el vencimiento a los 7 días y varios dispositivos (SC-006), en `apps/svc-identity/test/sessions.int-spec.ts`
- [X] T051 [P] [US2] Probar que el correo inexistente y la contraseña equivocada dan la misma respuesta (FR-010) en `apps/svc-identity/test/sessions.enumeration.int-spec.ts`
- [X] T052 [P] [US2] Probar entrar, volver a la página pedida y salir en `tests/e2e/login.spec.ts`

### Implementation for User Story 2

- [X] T053 [P] [US2] Definir el esquema de acceso en `packages/contracts/src/identity/session.ts`
- [X] T054 [US2] Implementar el acceso con respuesta uniforme y el cierre inmediato (FR-009, FR-010, FR-012, FR-013) en `apps/svc-identity/src/sessions/login.service.ts`
- [X] T055 [US2] Exponer `POST /sessions` y `DELETE /sessions/current` en `apps/svc-identity/src/sessions/sessions.controller.ts`
- [X] T056 [US2] Crear la pantalla `/entrar` y el cierre de sesión en `apps/web/src/features/account/login-page.tsx`
- [X] T057 [US2] Proteger las rutas privadas y volver a la página pedida, solo dentro del sitio, en `apps/web/src/features/account/require-session.tsx`

**Checkpoint**: **primera demostración**: registrarse, entrar y salir.

---

## Phase 5: User Story 3 - Bloqueo por intentos fallidos (Priority: P2)

**Goal**: nadie puede adivinar una contraseña por insistencia.

**Independent Test**: fallar 5 veces y comprobar que la contraseña correcta se rechaza durante 15 minutos.

### Tests for User Story 3

- [X] T058 [P] [US3] Probar los 5 criterios con un reloj controlado (SC-004) en `apps/svc-identity/test/lockout.int-spec.ts`
- [X] T059 [P] [US3] Probar 50 intentos simultáneos: como máximo 5 llegan a verificar la contraseña, en `apps/svc-identity/test/lockout.concurrency.int-spec.ts`
- [X] T060 [P] [US3] Probar el límite de 20 accesos fallidos por origen y que uno correcto no cuenta en `apps/svc-identity/test/origin-limit.int-spec.ts`

### Implementation for User Story 3

- [X] T061 [US3] Implementar la reserva del intento antes de verificar (FR-015, FR-016) en `apps/svc-identity/src/sessions/attempt.repository.ts`
- [X] T062 [US3] Aplicar el bloqueo y el límite por origen al acceso (FR-017) en `apps/svc-identity/src/sessions/login.service.ts`
- [X] T063 [US3] Mostrar la regla de bloqueo y el tiempo de espera en `apps/web/src/features/account/login-page.tsx`

**Checkpoint**: el bloqueo funciona incluso con peticiones simultáneas.

---

## Phase 6: User Story 4 - Ver y corregir mis datos (Priority: P2)

**Goal**: cada persona controla sus propios datos.

**Independent Test**: cambiar nombre, correo y contraseña, y volver a entrar con los datos nuevos.

### Tests for User Story 4

- [X] T064 [P] [US4] Probar los 4 criterios, el aviso por cambios simultáneos y el aislamiento entre personas (FR-023) en `apps/svc-identity/test/me.int-spec.ts`
- [X] T065 [P] [US4] Probar la corrección de datos y el cierre en otros dispositivos, y la accesibilidad de las cuatro pantallas (SC-008), en `tests/e2e/account.spec.ts`

### Implementation for User Story 4

- [X] T066 [P] [US4] Definir los esquemas de corrección en `packages/contracts/src/identity/me.ts`
- [X] T067 [US4] Implementar la corrección de datos con control de versión (FR-018, FR-019) en `apps/svc-identity/src/accounts/me.service.ts`
- [X] T068 [US4] Implementar el cambio de correo y contraseña; la contraseña actual fallida cuenta para el bloqueo (FR-020, FR-021), en `apps/svc-identity/src/accounts/credentials.service.ts`
- [X] T069 [US4] Implementar la consulta del historial de consentimientos propios (FR-018, FR-026) en `apps/svc-identity/src/consents/consents.service.ts`
- [X] T070 [US4] Exponer las operaciones de `/me` del contrato en `apps/svc-identity/src/accounts/me.controller.ts`
- [X] T071 [US4] Permitir editar los datos y ver los consentimientos en `apps/web/src/features/account/account-page.tsx`
- [X] T072 [US4] Crear la pantalla `/cuenta/seguridad` en `apps/web/src/features/account/security-page.tsx`

**Checkpoint**: las cuatro historias funcionan.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: comprobar el conjunto y desplegarlo.

- [X] T073 [P] Revisar los controles de nivel 1 de OWASP ASVS y anotar el resultado en `docs/security/asvs-identity.md`
- [X] T074 [P] Registrar las decisiones de tecnología, login propio y cifrado en `docs/adr/`
- [X] T075 [P] Actualizar el modelo entidad-relación con las 9 tablas en `docs/database/identidad.md`
- [X] T076 [P] Programar la limpieza diaria de `limite_origen` en `apps/svc-identity/src/infrastructure/persistence/cleanup.service.ts`
- [X] T077 Medir memoria y tiempo de acceso (SC-002) y anotar el resultado en `docs/adr/`
- [X] T081 Corregir en `OriginLimitService` la carrera por la que una petición recibe 429 y `rememberFull` marca la ventana como llena, aunque la última reserva en curso se haya devuelto mientras esperaba la base. Probar ese orden con una prueba unitaria. Obligatoria antes de T078.
- [ ] T078 Preparar el despliegue de la VM 1, con TLS hacia PostgreSQL en la VM 3, en `compose.vm.yaml`
- [ ] T079 Escribir la guía de despliegue, respaldo de datos y respaldo de claves en `docs/deployment/identity.md`. Desde
  R3, el respaldo de datos incluye los volúmenes `documentos` y **`fotos`** (logos y fotos del catálogo): sin `fotos`, las
  ofertas quedan sin imágenes.
- [ ] T080 Completar todas las comprobaciones de `specs/001-user-accounts/quickstart.md`, incluida la prueba con personas (SC-001, SC-007)

---

## Dependencies & Execution Order

```text
Fase 1 → Fase 2 → US1 → US2 → US3 → Fase 7
                    └────────→ US4 ──┘
```

- **US1** necesita solo la base.
- **US2** usa las cuentas creadas por US1.
- **US3** amplía el acceso de US2.
- **US4** necesita US2. T068 usa además T061, de US3.
- Dentro de cada historia: pruebas, esquemas, servicio, API y pantalla.
- T011 a T018 modifican el mismo archivo, así que van una después de otra.

## Parallel Example: User Story 1

```text
A la vez: T035, T036, T037 y T038 (pruebas)
Después, a la vez: T039, T040, T041
Luego, en orden: T042 → T043 → T044 → T045 → T046 → T048 → T049
```

## Implementation Strategy

1. **Base (T001 a T034)**: detenerse y comprobar que todo arranca.
2. **US1 y US2 (T035 a T057)**: detenerse y mostrar la primera demostración.
3. **US3 (T058 a T063)** y **US4 (T064 a T072)**: probar cada una por separado.
4. **Cierre (T073 a T080)**: revisión de seguridad y despliegue en las máquinas virtuales.

Al terminar cada fase, una persona revisa el resultado antes de continuar.
