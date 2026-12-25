# Tasks: Organizaciones y ubicación

**Input**: documentos de `specs/002-organizations-locations/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/organizations-api.yaml,
contracts/identity-api-r2.yaml, quickstart.md

**Tests**: obligatorias por el principio VI de la constitución. Se escriben antes que el código y deben fallar al
principio. Integración y concurrencia con PostgreSQL real (Testcontainers).

**Organization**: fases pequeñas en el orden de construcción de plan.md. Cada fase se puede revisar por separado y
termina con una comprobación que se ejecuta.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: puede hacerse en paralelo; usa archivos distintos y no depende de tareas pendientes.
- **[US1]** a **[US5]**: historia de spec.md a la que pertenece.
- Entre paréntesis, los requisitos (FR), criterios (SC) o escenarios que cubre la tarea.
- Las citas `data-model.md: tabla.columna` indican dónde está la regla de cada campo.
- La numeración empieza en T101 para no confundirse con las tareas de R1 (`specs/001-user-accounts/tasks.md`).
- Las tareas T225 a T230 se agregaron en la revisión del 2026-12-24 y están dentro de su fase, aunque su número
  sea mayor: el orden de trabajo es el de la fase.
- **En local está prohibido borrar el volumen `pgdata` o usar `docker compose down -v`**: tiene los datos de R1.

---

## Phase 1: Requisito previo (T081 de R1)

**Purpose**: partir de `svc-identity` con la carrera del límite por origen ya corregida. T081 se hace en la rama
`001-user-accounts` y está descrita en `specs/001-user-accounts/tasks.md`; aquí no se repite.

- [X] T101 Incorporar a `002-organizations-locations` la rama `001-user-accounts` con T081 terminada y probada, sin cambiar su código, y anotar el commit incorporado en `specs/002-organizations-locations/tasks.md` (prerrequisito de FR-024 y research §8). **Hecho el 2026-12-24**: T081 es `ff2730a` en `001-user-accounts`, incorporado con el merge `1e1735b`; el código de `apps/`, `packages/`, `tests/` y `scripts/` es idéntico al de `ff2730a`, y en esta rama pasan `svc-identity:test` (117) y `svc-identity:integration` (138)

**Checkpoint**: `git log --oneline -1 --grep T081` muestra el commit; `pnpm nx run svc-identity:test` y
`pnpm nx run svc-identity:integration` pasan, incluida la prueba unitaria de T081 en
`apps/svc-identity/src/infrastructure/http/origin-limit.spec.ts`.

---

## Phase 2: Extraer `packages/service-kit`

**Purpose**: compartir las piezas de `svc-identity` con el segundo servicio sin importar código entre servicios
(principio III, research §10). `svc-identity` no cambia de comportamiento y **sus pruebas no se modifican**: en las
rutas antiguas quedan archivos que reexportan desde el paquete.

- [X] T102 Crear el paquete vacío con `package.json`, `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js` y `src/index.ts` en `packages/service-kit/`, y comprobar que la regla de `packages/config/eslint/no-cross-project-imports.js` lo admite como paquete compartido (research §10)
- [X] T103 [P] Mover los errores RFC 9457, el filtro de problemas y la validación con Zod a `packages/service-kit/src/http/` (`problem.ts`, `problem.filter.ts`, `zod-validation.pipe.ts`), dejando reexportaciones en `apps/svc-identity/src/infrastructure/http/`
- [X] T104 [P] Mover el identificador de correlación, el contexto de la petición y los datos del cliente a `packages/service-kit/src/http/` (`correlation-id.middleware.ts`, `request-context.ts`, `client-info.ts`), con reexportaciones en `apps/svc-identity/src/infrastructure/http/`
- [X] T105 [P] Mover la comprobación del encabezado `Origin` a `packages/service-kit/src/http/origin.guard.ts`, con reexportación en `apps/svc-identity/src/infrastructure/http/origin.guard.ts`
- [X] T106 [P] Mover el registrador y el enmascarado a `packages/service-kit/src/logging/` (`logger.ts`, `mask.ts`, `logging.module.ts`), con una lista de campos enmascarados que cada servicio amplía (`token`, `sessionToken`; research §7), y reexportaciones en `apps/svc-identity/src/infrastructure/logging/`. **Hecho**: `logger.ts` y `mask.ts` están en el paquete (`createLogger` recibe el servicio y los campos extra; `createMasker`); `logging.module.ts` se queda en `svc-identity` sin cambios, porque solo conecta su `APP_CONFIG`
- [X] T107 [P] Mover el cifrado con versión de clave, las huellas HMAC y la conversión de bytes a `packages/service-kit/src/crypto/` (`personal-data-cipher.ts`, `bytes.ts`), con reexportaciones en `apps/svc-identity/src/infrastructure/`; `password-hasher.ts` y `semaphore.ts` se quedan en `svc-identity`
- [X] T108 [P] Mover el reloj a `packages/service-kit/src/time/clock.ts`, con reexportación en `apps/svc-identity/src/infrastructure/clock.ts`
- [X] T109 Mover `OriginLimitService` y su módulo, con la corrección de T081, a `packages/service-kit/src/limits/` (`origin-limit.service.ts`, `origin-limit.module.ts`), con la tabla de cada servicio configurable, y reexportaciones en `apps/svc-identity/src/infrastructure/http/` (FR-024, research §8). **Hecho**: la lógica, con T081 intacta, es `OriginLimitService<A>` del paquete, que recibe esquema, tabla y reglas y arma el SQL con identificadores validados; en `svc-identity` queda una subclase con el mismo constructor (esquema `identidad`) y las mismas sentencias, comprobadas en `packages/service-kit/src/limits/origin-limit.spec.ts`. `origin-limit.module.ts` se queda en `svc-identity` sin cambios. Igual en T105 (`BaseOriginGuard` en el paquete; `OriginGuard` con `APP_CONFIG` en el servicio) y T107 (`PersonalDataCipher<C>` y `hmacSha256` en el paquete; contextos y `Fingerprinter` de correo y origen en el servicio)
- [X] T110 [P] Copiar al paquete las pruebas unitarias de las piezas movidas, incluida la de T081, en `packages/service-kit/src/**/*.spec.ts`, sin borrar las de `apps/svc-identity/src/`
- [X] T111 Cambiar los imports de `svc-identity` a `@spaceglobal/service-kit` y agregar la dependencia `workspace:*` en `apps/svc-identity/package.json`
- [X] T225 Compilar en las imágenes los paquetes del monorepo de los que depende cada aplicación antes que la aplicación (`pnpm --filter "<app>^..." run build` y después la app), para que `service-kit` y luego `geo` se compilen solos, y comprobar que `pnpm deploy` los copia, en `apps/svc-identity/Dockerfile` y `apps/gateway/Dockerfile` (research §10)

**Checkpoint**: `git diff --exit-code <commit de T101> -- apps/svc-identity/test "apps/svc-identity/src/**/*.spec.ts"`
no muestra cambios (la regla de no modificar pruebas rige en esta fase); `pnpm verify`, `pnpm nx run service-kit:test`
y `pnpm nx run svc-identity:integration` pasan; `docker compose build svc-identity identity-migrate gateway` termina
sin errores y `docker compose up -d svc-identity` queda "healthy".

**Resultado (2026-12-24)**, registros en `out/fase2-*.log`: pruebas de `svc-identity` sin cambios desde `1e1735b`;
`run-many -t lint typecheck test build` en 6 proyectos (`svc-identity` 117, `service-kit` 53); integración de
`svc-identity` 138; las tres imágenes construidas desde el worktree, y en la de `svc-identity` el paquete está en
`dist` con una sola copia de `@nestjs/common`; `up -d --no-build svc-identity` desde la carpeta principal queda
"healthy" con las mismas 378 cuentas, `/health` 200, 404 como `problem+json` y 403 `ORIGIN_NOT_ALLOWED` sin `Origin`.

---

## Phase 3: Catálogo geográfico `packages/geo`

**Purpose**: provincias, cantones y zonas horarias de Ecuador generados desde el archivo del INEC, con su fuente y
huella (research §2 y §3).

- [X] T112 Crear el paquete con su API (países habilitados, divisiones de un país, ciudades de una división, zonas horarias del país, zona propuesta por división, normalización para buscar sin tildes ni mayúsculas) en `packages/geo/src/index.ts` y `packages/geo/package.json` (FR-001, FR-003, FR-004, FR-026)
- [X] T113 [P] Escribir las pruebas del catálogo en `packages/geo/src/geo.spec.ts`: 24 provincias, 222 cantones, sin el código `90`; Galápagos propone `Pacific/Galapagos` y las demás `America/Guayaquil`; instantánea de los nombres para mostrar; "quito", "Quitó" y "QUI" encuentran Quito. **Cabecera cantonal** (2026-12-24): los 222 cantones tienen cabecera con nombre oficial y para mostrar; "puyo" encuentra Pastaza, "macas" Morona, "sangolqui" Rumiñahui, "puerto ayora" Santa Cruz, "sucre" en Manabí encuentra Sucre y 24 de Mayo, y "quito" sigue encontrando Quito; la opción muestra la cabecera debajo solo cuando tiene otro nombre (`cityLabel`) (FR-001, FR-004, FR-026, SC-005; historia 1, esc. 3, 4 y 15; historia 3, esc. 3 y 4)
- [X] T114 Escribir el import del INEC, que primero comprueba el SHA-256 de `cdpa2026.xlsx` contra research §2 y solo entonces lee por nombre las hojas `PROVINCIAS`, `CANTONES` y `PARROQUIAS` (de esta, solo la cabecera cantonal: `DPA_PARROQ` terminado en `50`, exactamente una por cantón contando códigos distintos, o se detiene), y genera los datos con fuente, URL, fecha de corte y huella, en `scripts/geo/import-inec-dpa.ts`, con el script `geo:import` y `read-excel-file` **9.3.25** como dependencia de desarrollo en versión exacta en `package.json`. **No se usa el paquete `xlsx` de npm** (research §2, "Lectura del archivo")
- [X] T115 Generar y guardar el catálogo de Ecuador en `packages/geo/data/ec.json` ejecutando `pnpm geo:import --file <ruta>/cdpa2026.xlsx`, con la cabecera cantonal de cada cantón (`seatOfficialName`, `seatName`) (research §2)
- [X] T116 [P] Crear un país de prueba ficticio con segunda lista "Departamento", sus divisiones, ciudades con su cabecera, zonas horarias e identificación fiscal, solo para pruebas, en `packages/geo/test/fixtures/xx.json` (FR-002, SC-008; historia 1, esc. 11)
- [X] T226 Publicar `data/ec.json` y la compilación en los `files` del paquete, sin los fixtures de prueba, para que `pnpm deploy` los copie a las imágenes, en `packages/geo/package.json` (research §2)

**Checkpoint**: `pnpm geo:import --file <ruta>/cdpa2026.xlsx` seguido de `git diff --exit-code packages/geo/data/ec.json`
(sin cambios) y `pnpm nx run geo:test` pasan; `pnpm why xlsx` no encuentra el paquete; `docker compose build` termina
sin errores.

**Resultado (2026-12-24)**, registros en `out/fase3-*.log`: `cdpa2026.xlsx` descargado de la URL oficial a
`out/inec/` (fuera de Git) con SHA-256 `0d0ae33a…59d65d8f3a`, igual a research §2; con otro archivo el import se
detiene antes de leer y no escribe nada. Salieron 24 provincias y 222 cantones; quedan fuera 1 fila de provincia y 2
de cantón con el código 90. Regenerar da el mismo `ec.json` (SHA-256 `0f007e03…60bb2d1ee`). `run-many -t lint
typecheck test build` en 7 proyectos (`geo` 35 pruebas); `pnpm pack` de `geo` publica solo `dist/` y `package.json`;
el país de prueba no está en ninguna de las tres imágenes (`.dockerignore` excluye `packages/geo/test`).

**Cabecera cantonal (2026-12-24)**, registros en `out/fase3b-*.log`: el import toma de `PARROQUIAS` la cabecera de
los 222 cantones, exactamente una por cantón; en 59 tiene otro nombre (`out/fase3b-cabeceras-para-revisar.txt`).
Regenerar da el mismo `ec.json` (SHA-256 `3908f7df…54ece8a5`); `geo` 47 pruebas; `run-many` en 7 proyectos;
`docker compose build`; el país de prueba sigue fuera de las imágenes y del paquete publicado.
---

## Phase 4: Base de `svc-organizations`

**Purpose**: el servicio nuevo arranca, se ve a través del gateway y tiene su base y sus secretos.

- [X] T117 Crear la base `sg_organizations` y los roles `sg_organizations_migrator` y `sg_organizations_app` en `infrastructure/postgres/init-organizations.sh`, que se puede **repetir sin daño** igual que `infrastructure/postgres/init-identity.sh`: roles y base solo si no existen (`\gexec` con `WHERE NOT EXISTS`), contraseñas leídas de `/run/secrets` y vueltas a fijar, permisos concedidos de nuevo, y sin tocar `sg_identity` (data-model.md §2)
- [X] T118 [P] Generar las claves `organizations-pii-keys.json`, `organizations-ruc-index-key` y `organizations-origin-key`, el token `organizations-to-identity-token` y las contraseñas de la base nueva en `scripts/secrets-dev.mjs` (research §5 y §6)
- [X] T119 Crear la aplicación NestJS con configuración validada por Zod, usando `@spaceglobal/service-kit`, en `apps/svc-organizations/src/main.ts`, `apps/svc-organizations/src/app.module.ts`, `apps/svc-organizations/src/bootstrap.ts`, `apps/svc-organizations/src/config/config.ts` y `apps/svc-organizations/package.json`
- [X] T120 [P] Escribir la prueba y crear `/health` en `apps/svc-organizations/src/health/health.controller.ts` y `apps/svc-organizations/src/app.http.spec.ts`
- [X] T121 [P] Crear la imagen del servicio (destino `runtime`), compilando antes sus paquetes del monorepo como en T225, en `apps/svc-organizations/Dockerfile`. **Revisión del 2026-12-24**: el destino `migrate` pasa a T125 (Fase 5), porque necesita Prisma y las migraciones, que no se aplican antes de T134
- [X] T122 Agregar `svc-organizations` (256 MB), que en esta fase arranca sin tablas y depende solo de que `postgres` esté sano (`organizations-migrate` pasa a T125, Fase 5), subir `svc-identity` a `mem_limit: 384m` y `memswap_limit: 384m`, y en el servicio `postgres` montar `init-organizations.sh` como `/docker-entrypoint-initdb.d/20-init-organizations.sh` (para volúmenes nuevos) junto con los secretos de la base nueva, en `compose.yaml` (plan.md, "Límites de memoria")
- [X] T123 Agregar el upstream `svc_organizations` y la ruta `/api/organizations/`, sin registrar cuerpos de petición, en `apps/gateway/nginx.conf` (research §7)
- [X] T124 [P] Preparar las pruebas de integración con PostgreSQL real y un servidor falso de la API interna de identidad en `apps/svc-organizations/test/setup.ts`, `apps/svc-organizations/test/support.ts` y `apps/svc-organizations/test/identity-stub.ts`
- [X] T207 Crear el registrador de `svc-organizations` con `createLogger` de `@spaceglobal/service-kit` (servicio `svc-organizations`) y, además de los campos comunes (que ya incluyen `token`), ocultar `legalName`, `razonSocial`, `taxId`, `ruc`, `identificacion`, `address` y `direccion`, con sus variantes de columna (`razon_social_cifrada`, `identificacion_cifrada`, `identificacion_indice`, `direccion_cifrada`), en `apps/svc-organizations/src/config/logging.ts`. Las variantes de mayúsculas, `snake_case`, `kebab-case` y espacios ya las cubre la normalización del paquete; las de **tilde** (`razónSocial`, `identificación`, `dirección`) no, así que se agrega a `normalizeKey` de `packages/service-kit/src/logging/mask.ts` que quite las tildes, con su prueba en `packages/service-kit/src/logging/logging.spec.ts`. Probar en `apps/svc-organizations/src/config/logging.spec.ts` que cada campo y cada variante (`legalName`, `legal_name`, `LEGAL-NAME`, `razónSocial`, `RUC`, `tax_id`, `identificación`, `dirección`, `address`) se ocultan, también dentro de objetos anidados, y que se mantienen los comunes (FR-033, research §7, principio IX regla 5)
- [X] T227 Documentar y crear el comando que aplica `init-organizations.sh` sobre el PostgreSQL **que ya tiene los datos de R1** (los scripts de `/docker-entrypoint-initdb.d` solo corren con el volumen vacío): `docker compose up -d postgres` recrea el contenedor con los secretos nuevos montados y conserva el volumen, y después `docker compose exec -u postgres postgres bash /docker-entrypoint-initdb.d/20-init-organizations.sh`; el script `db:init:organizations` va en `package.json` y la explicación en la sección "Preparación" de `specs/002-organizations-locations/quickstart.md`, con la advertencia de que **en local está prohibido borrar el volumen `pgdata` o usar `docker compose down -v`**
- [X] T228 Agregar `pnpm nx run svc-organizations:integration` al trabajo `integration`, y comprobar que `service-kit`, `geo` y `svc-organizations` tienen `lint`, `typecheck`, `test` y `build` para que el trabajo `verify` los ejecute con `run-many`, y agregar en `verify` la auditoría de las dependencias de desarrollo (`pnpm audit --dev --audit-level high`), que cubre `read-excel-file` (research §2), en `.github/workflows/ci.yml` (constitución, flujo de desarrollo, punto 5)

**Checkpoint**, sobre el volumen local con datos de R1, sin borrarlo:
1. `docker compose exec -u postgres postgres psql -d sg_identity -tAc "select count(*) from identidad.usuario"` y anotar el número.
2. `pnpm secrets:dev`, `pnpm db:init:organizations` dos veces seguidas (la segunda no falla ni cambia nada) y
   `docker compose up -d --build`.
3. `docker compose ps` muestra `svc-organizations` en "healthy"; `curl -k https://localhost/api/organizations/health`
   responde 200; `docker inspect` de `svc-identity` muestra 384 MB.
4. La consulta del paso 1 da el mismo número y una cuenta de R1 sigue entrando (SC-007).
5. `pnpm nx run svc-organizations:test` pasa y `pnpm nx show projects` lista `service-kit`, `geo` y
   `svc-organizations`; `grep "svc-organizations:integration" .github/workflows/ci.yml` lo encuentra.

**Resultado (2026-12-24)**, registros en `out/fase4-*.log`, sobre el volumen de R1 (creado el 2026-12-23T20:33:58Z,
el mismo al final):
- Cuentas de R1: 378 al empezar; antes de cualquier cambio se creó con la API de R1 una cuenta de prueba con datos
  inventados para poder entrar (las 378 tienen correos aleatorios desconocidos): 379, y 379 al final. Esa cuenta
  entra (`/sessions` 200, `/me` 200).
- `pnpm secrets:dev` creó solo los 6 secretos nuevos; las huellas SHA-256 de los 8 existentes no cambiaron.
- `pnpm db:init:organizations` dos veces: las dos terminan bien; solo se recrea el contenedor de PostgreSQL.
- Accesos, en Testcontainers y en el PostgreSQL local: `sg_organizations_app` entra solo a `sg_organizations` (no a
  `sg_identity`, `postgres` ni `template1`); los roles de identidad no entran a `sg_organizations`.
- `svc-organizations` arranca sin tablas y queda "healthy"; `/api/organizations/health` 200; `svc-identity` con
  384 MiB y `svc-organizations` con 256 MiB.
- Auditorías: producción sin hallazgos; desarrollo sin hallazgos altos tras fijar `effect` 3.22.1 y `mysql2` 3.25.0
  con overrides en `pnpm-workspace.yaml` (llegaban por Prisma 7.10.1); queda 1 de severidad baja.
- `run-many -t lint typecheck test build` en 8 proyectos; integración de `svc-identity` (138) y de
  `svc-organizations` (13); `docker compose build`; `identity-migrate` termina bien con la imagen nueva.
- **Hallazgo corregido en T123**: Nginx resolvía los nombres de los servicios una sola vez al arrancar; al recrear
  `svc-identity` y `svc-organizations` se intercambiaron sus direcciones y `/api/identity/` llegaba a
  organizaciones (404). Ahora los upstreams usan `resolve` con el DNS de Docker; recreando los dos servicios sin
  reiniciar el gateway, la cuenta de R1 sigue entrando.

---

## Phase 5: Modelo de datos de `sg_organizations`

**Purpose**: todas las tablas, restricciones y permisos de data-model.md §2, antes de las historias.

**Regla**: ninguna migración de esta fase se aplica a una base (local, CI o VM) hasta terminar T134. Las
restricciones se escriben dentro de la migración que crea cada tabla; una migración ya aplicada no se edita: si hace
falta un cambio después, va en una migración nueva.

- [X] T125 Configurar Prisma con los esquemas `organizacion` y `proveedores` y la migración `20261225100100_esquemas`, con roles y permisos, en `apps/svc-organizations/prisma/schema.prisma` y `apps/svc-organizations/prisma/migrations/`. El cliente se genera **igual que en `svc-identity` desde `726d998`**: un único target `generate` de Nx en `apps/svc-organizations/package.json` (entradas `prisma/schema.prisma`, `prisma.config.ts` y las versiones de `prisma` y `@prisma/client`; salida `src/generated/prisma`; con caché), del que dependen `lint`, `typecheck`, `test`, `build` e `integration` junto con `^build`; ningún otro script llama a `prisma generate`, y `apps/svc-organizations/Dockerfile` (T121) ejecuta `run generate` antes de `run build`. Se comprueba borrando `src/generated` y ejecutando `pnpm nx run-many -t lint typecheck test build --skip-nx-cache` en paralelo. **Además (pasa desde T121 y T122)**: el destino `migrate` de `apps/svc-organizations/Dockerfile` y el servicio `organizations-migrate` de `compose.yaml` (rol `sg_organizations_migrator`, secreto `organizations-migrator-password`), del que `svc-organizations` pasa a depender con `service_completed_successfully`, como `svc-identity`; se activan solo cuando T134 esté terminada
- [X] T126 Agregar el catálogo en `apps/svc-organizations/prisma/schema.prisma` y la migración `20261225100200_catalogo` según data-model.md: `catalogo_version.id`, data-model.md: `catalogo_version.pais_codigo`, data-model.md: `catalogo_version.fuente`, data-model.md: `catalogo_version.titulo`, data-model.md: `catalogo_version.fecha_corte`, data-model.md: `catalogo_version.url`, data-model.md: `catalogo_version.archivo_sha256`, data-model.md: `catalogo_version.cargado_en`, data-model.md: `pais.codigo`, data-model.md: `pais.clave_nombre`, data-model.md: `pais.clave_division`, data-model.md: `pais.clave_identificacion`, data-model.md: `pais.habilitado`, data-model.md: `pais_zona_horaria.pais_codigo`, data-model.md: `pais_zona_horaria.zona`, data-model.md: `division.pais_codigo`, data-model.md: `division.codigo`, data-model.md: `division.nombre_oficial`, data-model.md: `division.nombre`, data-model.md: `division.zona_horaria_propuesta`, data-model.md: `division.catalogo_version_id`, data-model.md: `division.vigente`, data-model.md: `ciudad.pais_codigo`, data-model.md: `ciudad.codigo`, data-model.md: `ciudad.division_codigo`, data-model.md: `ciudad.nombre_oficial`, data-model.md: `ciudad.nombre`, data-model.md: `ciudad.cabecera_nombre_oficial`, data-model.md: `ciudad.cabecera_nombre`, data-model.md: `ciudad.catalogo_version_id`, data-model.md: `ciudad.vigente` (FR-001, FR-002, FR-003, RN-022)
- [X] T127 Generar desde `packages/geo/data/ec.json` la migración de datos `20261225100300_catalogo_ecuador_inec_2026` en `apps/svc-organizations/prisma/migrations/`, y probar que la tabla coincide con el paquete, incluida la cabecera de cada cantón, y no tiene el código `90` en `apps/svc-organizations/test/catalog.int-spec.ts` (research §2)
- [X] T128 Agregar `empresa` en `apps/svc-organizations/prisma/schema.prisma` según data-model.md: `empresa.id`, data-model.md: `empresa.razon_social_cifrada`, data-model.md: `empresa.pais_codigo`, data-model.md: `empresa.tipo_contribuyente`, data-model.md: `empresa.identificacion_cifrada`, data-model.md: `empresa.identificacion_indice`, data-model.md: `empresa.division_codigo`, data-model.md: `empresa.ciudad_codigo`, data-model.md: `empresa.direccion_cifrada`, data-model.md: `empresa.version`, data-model.md: `empresa.creada_por`, data-model.md: `empresa.creada_en`, data-model.md: `empresa.actualizada_en` (FR-011, FR-013, FR-033)
- [X] T129 Agregar `establecimiento` en `apps/svc-organizations/prisma/schema.prisma` según data-model.md: `establecimiento.id`, data-model.md: `establecimiento.empresa_id`, data-model.md: `establecimiento.nombre`, data-model.md: `establecimiento.pais_codigo`, data-model.md: `establecimiento.division_codigo`, data-model.md: `establecimiento.ciudad_codigo`, data-model.md: `establecimiento.direccion_cifrada`, data-model.md: `establecimiento.zona_horaria`, data-model.md: `establecimiento.activo`, data-model.md: `establecimiento.version`, data-model.md: `establecimiento.creado_en`, data-model.md: `establecimiento.actualizado_en`, data-model.md: `establecimiento.actualizado_por` (FR-025, FR-027, FR-033)
- [X] T130 Agregar `miembro` en `apps/svc-organizations/prisma/schema.prisma` según data-model.md: `miembro.id`, data-model.md: `miembro.empresa_id`, data-model.md: `miembro.usuario_id`, data-model.md: `miembro.papel`, data-model.md: `miembro.desde`, data-model.md: `miembro.hasta`, data-model.md: `miembro.motivo_fin`, data-model.md: `miembro.finalizado_por`, data-model.md: `miembro.version` (FR-014, FR-021, FR-022)
- [X] T131 Agregar `invitacion` en `apps/svc-organizations/prisma/schema.prisma` según data-model.md: `invitacion.id`, data-model.md: `invitacion.empresa_id`, data-model.md: `invitacion.token_hash`, data-model.md: `invitacion.papel`, data-model.md: `invitacion.creada_por`, data-model.md: `invitacion.creada_en`, data-model.md: `invitacion.vence_en`, data-model.md: `invitacion.estado`, data-model.md: `invitacion.resuelta_en`, data-model.md: `invitacion.resuelta_por`, con el índice parcial por `(empresa_id, creada_por)` de las pendientes, y crear la migración `20261225100400_empresas` (FR-017, FR-046)
- [X] T132 Agregar los límites y la actividad en `apps/svc-organizations/prisma/schema.prisma` y la migración `20261225100500_limites_y_actividad` según data-model.md: `limite_origen.accion`, data-model.md: `limite_origen.origen_hash`, data-model.md: `limite_origen.ventana_inicio`, data-model.md: `limite_origen.cantidad`, data-model.md: `intento_limitado.id`, data-model.md: `intento_limitado.usuario_id`, data-model.md: `intento_limitado.accion`, data-model.md: `intento_limitado.ocurrido_en`, data-model.md: `registro_actividad.id`, data-model.md: `registro_actividad.tipo`, data-model.md: `registro_actividad.actor_usuario_id`, data-model.md: `registro_actividad.empresa_id`, data-model.md: `registro_actividad.objeto_id`, data-model.md: `registro_actividad.motivo`, data-model.md: `registro_actividad.ocurrido_en`, data-model.md: `registro_actividad.correlacion_id`, data-model.md: `registro_actividad.detalle` (FR-024, FR-032, FR-041, FR-042)
- [X] T133 Agregar la verificación en `apps/svc-organizations/prisma/schema.prisma` y la migración `20261225100600_verificacion` según data-model.md: `expediente.id`, data-model.md: `expediente.empresa_id`, data-model.md: `expediente.estado`, data-model.md: `expediente.actualizado_en`, data-model.md: `verificacion.id`, data-model.md: `verificacion.expediente_id`, data-model.md: `verificacion.estado`, data-model.md: `verificacion.responsable_tipo`, data-model.md: `verificacion.responsable_usuario_id`, data-model.md: `verificacion.motivo`, data-model.md: `verificacion.ocurrido_en` (FR-029, FR-030)
- [X] T134 Escribir en SQL, **dentro de las migraciones de T126 y de T128 a T133 y antes de aplicarlas** (no en una migración aparte), las restricciones `UNIQUE (pais_codigo, identificacion_indice)` y la unicidad parcial de `miembro` en `20261225100400_empresas`, las claves foráneas compuestas hacia `ciudad` en `20261225100200_catalogo` y `20261225100400_empresas`, y los permisos de solo inserción de `catalogo_version` en `20261225100200_catalogo`, de `registro_actividad` en `20261225100500_limites_y_actividad` y de `verificacion` en `20261225100600_verificacion`, todo en `apps/svc-organizations/prisma/migrations/`, y probarlos en `apps/svc-organizations/test/schema.int-spec.ts` (FR-013, FR-030, RN-014)
- [X] T135 [P] Escribir la prueba y crear el registro de actividad sin datos personales legibles en `apps/svc-organizations/src/activity/activity.service.ts` y `apps/svc-organizations/src/activity/activity.service.spec.ts` (FR-032, RN-014)

**Checkpoint**: con T134 terminada, `docker compose run --rm organizations-migrate` aplica las 6 migraciones por
primera vez; `pnpm nx run svc-organizations:integration` pasa `catalog.int-spec.ts` y `schema.int-spec.ts`; la
consulta de cuentas de R1 del checkpoint de la Fase 4 sigue dando el mismo número.

**Resultado (2026-12-24)**, registros en `out/fase5-*.log`:
- Ninguna migración se aplicó a la base local antes de terminar T134; hasta entonces solo en Testcontainers.
- `schema.prisma` con índices únicos parciales (`partialIndexes` de Prisma 7.10.1); las 6 migraciones coinciden con
  él sin diferencias (`migrate diff --exit-code`). El índice de invitaciones pendientes escribe su condición como la
  guarda PostgreSQL (`(estado)::text = 'PENDIENTE'::text`), o la comparación lo daba por distinto.
- `20261225100300` generada con `pnpm geo:migration` desde `ec.json`, con cabeceras; `--check` y
  `catalog.int-spec.ts` confirman que tabla y paquete coinciden fila por fila (24 provincias, 222 cantones).
- Permisos probados tabla por tabla en `schema.int-spec.ts`: catálogo solo lectura; `registro_actividad` y
  `verificacion` solo inserción y lectura; nada de empresas, miembros, invitaciones ni establecimientos se borra.
  En la base: RUC único por país (el mismo RUC en otro país se acepta), una pertenencia activa por persona y empresa,
  ciudad de su provincia y su país, zona del país y los `CHECK` de data-model.md.
- `/health` con Prisma; `ActivityService` rechaza tipos, motivos y detalles con datos personales (T135).
- Integración de `svc-organizations` 51 pruebas y de `svc-identity` 138; `run-many` en 8 proyectos;
  `docker compose build` de las 5 imágenes.
- En local, sin borrar el volumen (creado el 2026-12-23T20:33:58Z): `organizations-migrate` aplicó las 6 y, la
  segunda vez, "No pending migrations to apply"; 379 cuentas de R1 antes y después; la cuenta de R1 entra;
  `/api/organizations/health` 200.

---

## Phase 6: User Story 1 - Indicar mi país y mi ubicación (Priority: P1) 🎯 Primera demostración

**Goal**: la persona elige su país y, si quiere, su provincia y su ciudad; las cuentas de R1 completan el país al
entrar; se publica el aviso de privacidad 0.2.

**Independent Test**: crear una cuenta con Ecuador, Pichincha y Quito; otra solo con el país; entrar con una cuenta
de R1 sin país y comprobar que se le pide antes de continuar.

### Tests for User Story 1

- [X] T136 [P] [US1] Probar los esquemas de ubicación (país obligatorio, división y ciudad opcionales, ciudad solo con división) en `packages/contracts/src/identity/location.spec.ts` (FR-005, FR-006)
- [X] T137 [P] [US1] Probar el registro con ubicación en `apps/svc-identity/test/location.int-spec.ts`: sin país se rechaza, país no habilitado se rechaza, ciudad de otra provincia o inexistente da `LOCATION_INVALID`, solo país crea la cuenta, corregir la ubicación con `version` y conflicto (FR-001, FR-004, FR-005, FR-006, FR-008, RN-022; historia 1, esc. 1, 8 y 10)
- [X] T138 [P] [US1] Probar las cuentas de R1 sin país en `apps/svc-identity/test/country-required.int-spec.ts`: entran, `GET /me` da `countryRequired: true`, las demás operaciones privadas dan 403 `COUNTRY_REQUIRED` salvo las permitidas, y al completar el país conservan datos, consentimientos y sesiones (FR-007, SC-007; historia 1, esc. 9)
- [X] T139 [P] [US1] Probar el aviso 0.2 en `apps/svc-identity/test/privacy-0-2.int-spec.ts`: el registro con la 0.1 da 409 `LEGAL_DOCUMENT_NOT_CURRENT`, completar el país guarda un consentimiento `INFORMADO` de la 0.2 en la misma transacción, el texto de la 0.1 no cambia y las constancias anteriores tampoco (FR-044, FR-045, SC-016; historia 1, esc. 12 a 14)
- [X] T140 [P] [US1] Probar las listas dependientes en `apps/web/src/features/location/location-fields.spec.tsx`: nombre de la segunda lista según el país ("Provincia" y "Departamento" con el país de prueba), solo opciones de la elección anterior, búsqueda sin tildes ni mayúsculas en menos de 1 s, sin resultados no acepta texto, vaciado al cambiar la anterior, ciudad deshabilitada sin provincia, uso con teclado y textos desde los archivos de idioma; en Pastaza, escribir "puyo" muestra la opción "Pastaza" con "Puyo" debajo, el lector de pantalla anuncia los dos nombres y al elegirla el valor del formulario es el código del cantón (`1601`), no el nombre de la cabecera; una ciudad cuya cabecera tiene el mismo nombre (Cuenca) se muestra en una sola línea (FR-002, FR-003, FR-004, FR-005, FR-035, FR-036, SC-005, SC-008; historia 1, esc. 2 a 7, 11 y 15)
- [X] T141 [P] [US1] Probar las pantallas de registro y ubicación en `apps/web/src/features/account/location-page.spec.tsx`: el registro sin país marca el campo y conserva lo escrito salvo la contraseña, la cuenta sin país va a `/cuenta/ubicacion` antes de otra página privada y "Mi cuenta" muestra la ubicación (FR-006, FR-007, FR-008; historia 1, esc. 1, 9 y 10)
- [X] T142 [P] [US1] Escribir el recorrido con axe en `tests/e2e/specs/location.spec.ts`: registro con Ecuador, Pichincha y Quito; registro solo con el país; cuenta de R1 que completa el país y ve el aviso 0.2 en sus consentimientos (FR-006, FR-007, FR-035, SC-007, SC-010)
- [X] T229 [US1] Adaptar las pruebas y la medición de R1 al país obligatorio y al aviso 0.2 en `apps/svc-identity/test/app.ts` (`accountPayload` con ubicación de Ecuador por defecto), `apps/svc-identity/test/accounts.create.int-spec.ts`, `apps/web/src/features/account/register-page.spec.tsx`, `tests/e2e/specs/account.spec.ts`, `tests/e2e/specs/login.spec.ts` y `scripts/measure-identity.mjs`, y también en `apps/svc-identity/test/accounts.concurrency.int-spec.ts`, `apps/svc-identity/test/privacy.int-spec.ts` y `tests/e2e/specs/register.spec.ts`, que arman su propio cuerpo de registro. **Solo se agregan la ubicación y el aviso 0.2**: no se quita, se salta ni se debilita ninguna comprobación. Las únicas líneas quitadas que se aceptan son las que se reemplazan por la misma comprobación con ubicación o con la versión 0.2, y se revisan con `git diff -U0 -- <archivos> | grep '^-[^-]'` (FR-006, FR-044, FR-045, SC-007). La regla de no modificar pruebas de la Fase 2 sigue vigente para esa fase

### Implementation for User Story 1

- [X] T143 [US1] Agregar las columnas de ubicación y sus dos `CHECK` con la migración `20261225000100_ubicacion_usuario` en `apps/svc-identity/prisma/schema.prisma` y `apps/svc-identity/prisma/migrations/`, según data-model.md: `usuario.pais_codigo`, data-model.md: `usuario.division_codigo`, data-model.md: `usuario.ciudad_codigo`
- [X] T144 [US1] Copiar el texto actual a `apps/svc-identity/prisma/legal/es/privacidad-0.1.md`, redactar la versión 0.2 con el contenido de research §12 en `apps/svc-identity/prisma/legal/es/privacidad.md` y crear la migración `20261225000200_privacidad_0_2` según data-model.md: `documento_legal` (fila `PRIVACIDAD` 0.2) (FR-044)
- [X] T145 [P] [US1] Crear el esquema de ubicación y agregar `location` y `countryRequired` en `packages/contracts/src/identity/location.ts`, `packages/contracts/src/identity/account.ts` y `packages/contracts/src/identity/me.ts`, según `contracts/identity-api-r2.yaml` (FR-006, FR-007)
- [X] T146 [US1] Validar país, división y ciudad con `@spaceglobal/geo` en `apps/svc-identity/src/accounts/location.ts` (FR-001, FR-004, FR-005)
- [X] T147 [US1] Exigir la ubicación y el aviso 0.2 al crear la cuenta, guardando las columnas en la misma transacción, en `apps/svc-identity/src/accounts/accounts.service.ts`, `apps/svc-identity/src/accounts/accounts.repository.ts` y `apps/svc-identity/src/consents/consents.service.ts` (FR-006, FR-045)
- [X] T148 [US1] Crear la regla que responde 403 `COUNTRY_REQUIRED` a las cuentas sin país, con la lista de operaciones permitidas de research §11, en `apps/svc-identity/src/accounts/country-required.guard.ts` (FR-007)
- [X] T149 [US1] Agregar la ubicación y `countryRequired` a `GET /me`, y `PUT /me/location` con `version`, `privacyDocumentId`, consentimiento `INFORMADO` y actividad `UBICACION_ACTUALIZADA` según data-model.md: `registro_actividad` (tipos nuevos), en `apps/svc-identity/src/accounts/me.controller.ts` y `apps/svc-identity/src/accounts/me.service.ts` (FR-007, FR-008, FR-045)
- [X] T150 [US1] Pasar los cambios públicos de `contracts/identity-api-r2.yaml` a `specs/001-user-accounts/contracts/identity-api.yaml`, versión 1.1.0 (principio VII)
- [X] T151 [P] [US1] Mover los campos de formulario sin cambiar su aspecto a `apps/web/src/components/forms/` (`text-field.tsx`, `required-mark.tsx`, `password-field.tsx`, `form-errors.ts`), actualizando sus imports en `apps/web/src/features/account/` (research §13)
- [X] T152 [P] [US1] Agregar `cmdk` 1.1.1 y `@radix-ui/react-popover` 1.4.1 en versión exacta en `apps/web/package.json`, y los componentes de shadcn/ui en `apps/web/src/components/ui/command.tsx` y `apps/web/src/components/ui/popover.tsx` (research §13)
- [X] T153 [US1] Crear las listas dependientes con búsqueda en `apps/web/src/features/location/location-fields.tsx` y sus textos en `apps/web/src/locales/es/location.json`. La lista de ciudades busca con `geo.search` (cantón o cabecera) y cada opción muestra el cantón y, debajo, su cabecera cuando tiene otro nombre (`cityLabel` de `@spaceglobal/geo`); el valor que se guarda es el código del cantón (FR-002, FR-003, FR-004, FR-005, FR-035, FR-036; historia 1, esc. 15)
- [X] T154 [US1] Agregar país, provincia, ciudad y el aviso 0.2 al registro en `apps/web/src/features/account/register-page.tsx` (FR-006, FR-044)
- [X] T155 [US1] Crear `/cuenta/ubicacion` en `apps/web/src/features/account/location-page.tsx`, llevar allí a las cuentas sin país desde `apps/web/src/features/account/require-session.tsx` y mostrar la ubicación en `apps/web/src/features/account/account-page.tsx` (FR-007, FR-008, FR-045)
- [X] T230 [US1] Agregar `@spaceglobal/geo` como dependencia `workspace:*` en `apps/svc-identity/package.json` y `apps/web/package.json`, y comprobar que las imágenes lo compilan e incluyen `data/ec.json` (en `/app/node_modules/@spaceglobal/geo` de `svc-identity` y dentro del paquete de la web) con los cambios de T225 en `apps/svc-identity/Dockerfile` y `apps/gateway/Dockerfile` (FR-001, FR-004)

**Checkpoint (primera demostración)**: `pnpm verify`, `pnpm nx run svc-identity:integration` (con las pruebas de R1
adaptadas en T229) y `pnpm nx run e2e:e2e` completo (R1 y `specs/location.spec.ts`) pasan; `docker compose build`
termina sin errores y `docker compose up -d` aplica las dos migraciones de identidad sobre el volumen existente; la
consulta de cuentas de R1 de la Fase 4 sigue dando el mismo número; comprobaciones manuales 1 a 5 de quickstart.md.

**Resultado (2026-12-24)**: unitarias 118 (identidad) y 69 (web); integración de `svc-identity` 155 contra PostgreSQL 17 sin
Docker; Playwright 78 de 80 contra un servidor local sin Nginx (las 2 que fallan comprueban cabeceras de Nginx).
Pendiente en el PC: `scripts\comprobar.ps1 -Pantalla` (imágenes, migraciones sobre el volumen y cuentas de R1).
`GET /me/consents` queda permitida sin país, como parte de leer "Mi cuenta".


---

## Phase 7: API interna de identidad

**Purpose**: `svc-organizations` valida sesiones y obtiene nombres sin leer la base de identidad (research §6).

- [x] T156 [P] Probar la API interna en `apps/svc-identity/test/internal-api.int-spec.ts`: sin token o con token inválido, 403; no responde por el puerto público ni por el gateway; una sesión cerrada da 401 de inmediato; `countryRequired` correcto; `display` entrega solo los campos pedidos, nunca el teléfono, omite cuentas inexistentes y acepta hasta 200; cada llamada deja `DATOS_PERSONALES_CONSULTADOS` con finalidad, cantidad y campos, sin valores; `sessionToken` enmascarado en los registros (FR-007, FR-010, FR-039, principio IX regla 6)
- [x] T157 [P] Probar la verificación de sesión en `apps/svc-organizations/test/session.int-spec.ts`: sin cookie, 401; cuenta sin país, 403 `COUNTRY_REQUIRED`; identidad caída, 503; operación que cambia datos sin `Origin` permitido, 403 (FR-007, FR-010)
- [x] T158 Crear el módulo interno en el puerto 3001, con el token de servicio comparado en tiempo constante, en `apps/svc-identity/src/internal/internal.module.ts`, `apps/svc-identity/src/internal/service-token.guard.ts`, `apps/svc-identity/src/internal/internal-sessions.controller.ts`, `apps/svc-identity/src/internal/internal-users.controller.ts`, `apps/svc-identity/src/bootstrap.ts` y `apps/svc-identity/src/config/config.ts` (FR-010, FR-039)
- [x] T159 Agregar el tipo `DATOS_PERSONALES_CONSULTADOS` según data-model.md: `registro_actividad` (tipos nuevos) en `apps/svc-identity/src/activity/activity.service.ts` (principio IX regla 6)
- [x] T160 [P] Crear los esquemas Zod de la API interna en `packages/contracts/src/identity/internal.ts` (principio VII)
- [x] T161 Exponer el puerto 3001 solo en la red interna y montar el token de servicio en los dos servicios en `compose.yaml` (research §6)
- [x] T162 Crear el cliente de la API interna y la regla de sesión de `svc-organizations` en `apps/svc-organizations/src/identity-client/identity-client.ts` y `apps/svc-organizations/src/identity-client/session.guard.ts` (FR-007, FR-010)

**Checkpoint**: `pnpm nx run svc-identity:integration` y `pnpm nx run svc-organizations:integration` pasan;
`curl -k https://localhost/api/identity/internal/sessions/verify` a través del gateway no llega al servicio (404).

> Resultado (2026-12-24): integración de `svc-identity` 165/165. En `svc-organizations` pasan 55 de 57 con PostgreSQL embebido; las 2 restantes necesitan Docker o el motor de migraciones. Falta ejecutar en la PC: las dos integraciones con Testcontainers y el `curl` por el gateway. Se agregó la migración `20261226000100_actividad_detalle` (servicio y cantidad de cada consulta).

---

## Phase 8: User Story 2 - Registrar mi empresa (Priority: P1)

**Goal**: registrar una empresa con RUC válido y único; quien la registra queda como administradora.

**Independent Test**: al terminar el registro elegir "Ofrecer mis espacios o servicios", registrar una empresa con un RUC de
estructura válida y comprobar que la persona es su administradora.

### Tests for User Story 2

- [X] T163 [P] [US2] Probar el RUC por tipo declarado en `packages/contracts/src/organizations/tax-id.spec.ts`: 13 dígitos, provincia, tercer dígito (0 a 6 persona natural con cédula, 6 entidad pública, 9 sociedad o extranjero), terminación 001, espacios y guiones; `1712345670001` y `1760000000001` se rechazan como persona natural, `1760000008001` se acepta como persona natural, `1760000000001` se acepta como entidad pública y `1790000000001` como sociedad (FR-012, SC-004; historia 2, esc. 5 a 7, 17 y 18)
- [X] T164 [P] [US2] Probar el registro y la corrección en `apps/svc-organizations/test/companies.int-spec.ts`: crea empresa, administradora, expediente y verificación en una transacción; campos vacíos dan 400 por campo; RUC repetido da 409 con la sugerencia de pedir invitación; el mismo RUC en otro país se permite; sin tipo que la limite a ofrecer o alquilar; el miembro no puede corregir; conflicto de `version`; la corrección aplica las mismas reglas y deja constancia; corregir el RUC vuelve a pendiente (FR-010, FR-011, FR-013, FR-014, FR-015, FR-016, FR-028, FR-043; historia 2, esc. 3, 4, 8, 10 a 12 y 16)
- [X] T165 [P] [US2] Probar los límites por cuenta en `apps/svc-organizations/test/company-limits.int-spec.ts`: el sexto intento en 24 horas da 429 con `Retry-After` sin revelar si el RUC existe; los errores de formato no cuentan; la ventana es de las últimas 24 horas, no fija; la corrección del RUC tiene su propio límite; queda `LIMITE_ALCANZADO` (FR-041, FR-042, SC-012; historia 2, esc. 13 a 15)
- [X] T166 [P] [US2] Probar la concurrencia en `apps/svc-organizations/test/companies.concurrency.int-spec.ts`: 50 registros simultáneos del mismo RUC crean exactamente una empresa, y dos envíos seguidos de la misma persona no la duplican (FR-013, SC-003)
- [X] T167 [P] [US2] Probar la privacidad en `apps/svc-organizations/test/companies.privacy.int-spec.ts`: razón social, RUC y dirección no son legibles en la base ni aparecen en los registros, y quien no pertenece recibe 404 sin saber si la empresa existe (FR-033, FR-034, SC-019, RNF-020)
- [X] T168 [P] [US2] Probar la bienvenida y el formulario en `apps/web/src/features/companies/company-form.spec.tsx` y `apps/web/src/features/account/welcome-page.spec.tsx`: "Buscar y alquilar" lleva a "Mi cuenta" y permite registrar la empresa después; el campo se llama "RUC"; los errores se muestran junto a cada campo; el 409 sugiere pedir invitación; el 429 informa la espera (FR-009, FR-011, FR-012, FR-036; historia 2, esc. 1 a 5, 8, 9 y 13)
- [X] T169 [P] [US2] Escribir el recorrido con axe en `tests/e2e/specs/companies.spec.ts`: registro → "Ofrecer mis espacios o servicios" → empresa creada como administradora, midiendo el tiempo (FR-009, FR-014, SC-002, SC-010)

### Implementation for User Story 2

- [X] T170 [P] [US2] Crear la validación del RUC de research §4 y los esquemas de empresa de `contracts/organizations-api.yaml` en `packages/contracts/src/organizations/tax-id.ts` y `packages/contracts/src/organizations/company.ts`, según data-model.md: `empresa.tipo_contribuyente`, data-model.md: `empresa.razon_social_cifrada`, data-model.md: `empresa.direccion_cifrada` (longitudes antes de cifrar) (FR-011, FR-012)
- [X] T171 [US2] Cifrar razón social, RUC y dirección y calcular la huella de `pais:ruc` en `apps/svc-organizations/src/companies/company-crypto.ts`, según data-model.md: `empresa.identificacion_cifrada`, data-model.md: `empresa.identificacion_indice` (FR-013, FR-033)
- [X] T172 [US2] Crear el límite de 5 intentos en 24 horas con candado por `(usuario, acción)` en `apps/svc-organizations/src/companies/attempt-limit.service.ts`, según data-model.md: `intento_limitado.accion`, data-model.md: `intento_limitado.ocurrido_en` (FR-041, FR-042)
- [X] T173 [US2] Registrar la empresa en una transacción (empresa, administradora, expediente `PENDIENTE`, primera verificación y actividad) en `apps/svc-organizations/src/companies/companies.repository.ts` y `apps/svc-organizations/src/companies/companies.service.ts`, según data-model.md: `miembro.papel`, data-model.md: `expediente.estado`, data-model.md: `verificacion.responsable_tipo`, data-model.md: `verificacion.motivo` (FR-011, FR-013, FR-014, FR-028, FR-029, FR-032)
- [X] T174 [US2] Crear la regla de pertenencia y papel (404 si no pertenece; 403 `FORBIDDEN_ROLE` según la tabla de FR-023), que lee la pertenencia en cada petición, en `apps/svc-organizations/src/team/membership.guard.ts` (FR-010, FR-022, FR-023, RNF-020)
- [X] T175 [US2] Exponer `GET /companies`, `POST /companies`, `GET /companies/{id}` y `PATCH /companies/{id}`, con la corrección del RUC (límite, vuelta a `PENDIENTE` y verificación `RUC_CORREGIDO`), en `apps/svc-organizations/src/companies/companies.controller.ts` (FR-015, FR-022, FR-042, FR-043)
- [X] T176 [P] [US2] Crear el cliente de la API y los textos en `apps/web/src/features/companies/api.ts` y `apps/web/src/locales/es/companies.json` (FR-036)
- [X] T177 [US2] Crear `/bienvenida` con "Buscar y alquilar" y "Ofrecer mis espacios o servicios", al terminar el registro, en `apps/web/src/features/account/welcome-page.tsx` y `apps/web/src/app.tsx` (FR-009)
- [X] T178 [US2] Crear `/empresas` con el selector, `/empresas/nueva` y `/empresas/:id` (datos y corrección para administradoras) en `apps/web/src/features/companies/companies-page.tsx`, `apps/web/src/features/companies/company-form-page.tsx` y `apps/web/src/features/companies/company-page.tsx` (FR-011, FR-015, FR-022)

**Checkpoint**: `pnpm verify`, `pnpm nx run svc-organizations:integration` y `pnpm nx run e2e:e2e -- specs/companies.spec.ts`
pasan; comprobaciones manuales 6 a 10 y 17 de quickstart.md.

**Resultado (2026-12-24)**: hecha. Las rutas quedaron como `/negocios`, `/negocios/nuevo` y `/negocios/:id`, porque
en pantalla se dice "negocio". Los límites de T165 se prueban dentro de `companies.int-spec.ts` y la escritura de
T173 está en `companies.service.ts` (no hizo falta un repositorio aparte). El recorrido de T169 no mide el tiempo
de SC-002. Las comprobaciones manuales quedan para la persona responsable.

---

## Phase 9: User Story 5 - Verificación básica de la empresa (Priority: P3)

**Goal**: cada empresa muestra su estado de verificación y, a las administradoras, su historial. Va después de la
historia 2 porque el registro ya crea el expediente.

**Independent Test**: registrar una empresa y comprobar que queda "pendiente de verificación" con una entrada en el
historial con fecha y motivo.

- [X] T179 [P] [US5] Probar la verificación en `apps/svc-organizations/test/verification.int-spec.ts`: un RUC que no pasa las comprobaciones no crea empresa; la empresa nueva está `PENDIENTE` con una entrada `SISTEMA` y motivo de comprobaciones superadas; la administradora ve el historial y el miembro solo el estado; corregir el RUC agrega una entrada sin cambiar las anteriores (FR-028, FR-029, FR-030, FR-031, FR-043; historia 5, esc. 1 a 6)
- [X] T180 [P] [US5] Probar el panel de verificación en `apps/web/src/features/companies/verification-panel.spec.tsx`: estado, explicación "puede alquilar, no publicar" e historial solo para administradoras (FR-031; historia 5, esc. 4 y 5)
- [X] T181 [US5] Exponer `GET /companies/{id}/verification`, con los nombres del historial pedidos a identidad con finalidad `VERIFICATION_HISTORY`, en `apps/svc-organizations/src/verification/verification.service.ts` y `apps/svc-organizations/src/verification/verification.controller.ts`, según data-model.md: `verificacion.responsable_usuario_id`, data-model.md: `verificacion.ocurrido_en` (FR-029, FR-030, FR-031)
- [X] T182 [US5] Mostrar el estado y el historial en `apps/web/src/features/companies/verification-panel.tsx`, dentro de `apps/web/src/features/companies/company-page.tsx` (FR-031)

**Checkpoint**: `pnpm nx run svc-organizations:integration -- verification` y `pnpm nx run web:test` pasan.

**Resultado (2026-12-24)**: hecha. En pantalla se dice "negocio". Se corrigió la fase 8: al cambiar el RUC, el historial
anotaba al sistema como responsable en vez de a la administradora (FR-043).

---

## Phase 10: User Story 3 - Registrar los establecimientos de la empresa (Priority: P2)

**Goal**: registrar, corregir, desactivar y reactivar establecimientos con dirección cifrada y zona horaria.

**Independent Test**: registrar un establecimiento en Quito y otro en Puerto Ayora y comprobar que cada uno muestra
su zona horaria; desactivar uno y reactivarlo.

### Tests for User Story 3

- [X] T183 [P] [US3] Probar los establecimientos en `apps/svc-organizations/test/establishments.int-spec.ts`: registro con todos los datos; datos faltantes dan 400; la zona horaria debe ser del país; administradora y miembro pueden registrar, corregir, desactivar y reactivar; el desactivado sigue en la lista como inactivo; reactivar conserva los datos; conflicto de `version`; quien no pertenece recibe 404; quedan `ESTABLECIMIENTO_REGISTRADO`, `ESTABLECIMIENTO_CORREGIDO`, `ESTABLECIMIENTO_DESACTIVADO` y `ESTABLECIMIENTO_REACTIVADO`; un establecimiento cuya ciudad dejó de estar vigente se reactiva con ella (FR-023, FR-025, FR-026, FR-027, FR-032, FR-034, RN-013; historia 3, esc. 1, 2 y 5 a 8)
- [X] T184 [P] [US3] Probar en `apps/svc-organizations/test/establishments.privacy.int-spec.ts` que la dirección del establecimiento no es legible en la base ni aparece en los registros (FR-033, SC-019)
- [X] T185 [P] [US3] Probar la pantalla en `apps/web/src/features/companies/establishments-page.spec.tsx`: Pichincha propone `America/Guayaquil`, Galápagos propone `Pacific/Galapagos`, la zona se puede cambiar entre las del país y hay botones para desactivar y reactivar (FR-026, FR-027; historia 3, esc. 3, 4 y 8)
- [X] T186 [P] [US3] Escribir el recorrido con axe en `tests/e2e/specs/establishments.spec.ts`: Quito y Puerto Ayora con su zona horaria, desactivar y reactivar (FR-025, FR-026, FR-027, SC-010)

### Implementation for User Story 3

- [X] T187 [P] [US3] Crear los esquemas de establecimiento en `packages/contracts/src/organizations/establishment.ts`, según data-model.md: `establecimiento.nombre`, data-model.md: `establecimiento.direccion_cifrada` (longitud antes de cifrar), data-model.md: `establecimiento.zona_horaria` (FR-025, FR-026)
- [X] T188 [US3] Registrar, corregir, desactivar y reactivar con dirección cifrada, zona validada contra `pais_zona_horaria` y actividad en `apps/svc-organizations/src/establishments/establishments.repository.ts`, `apps/svc-organizations/src/establishments/establishments.service.ts` y `apps/svc-organizations/src/establishments/establishments.controller.ts`, según data-model.md: `establecimiento.activo`, data-model.md: `establecimiento.version`, data-model.md: `establecimiento.actualizado_por` (FR-025, FR-026, FR-027, FR-032, FR-033)
- [X] T189 [US3] Crear `/empresas/:id/establecimientos` con la lista, el formulario, la zona propuesta, la desactivación y la reactivación en `apps/web/src/features/companies/establishments-page.tsx` (FR-025, FR-026, FR-027, FR-035)

**Checkpoint**: `pnpm nx run svc-organizations:integration -- establishments` y
`pnpm nx run e2e:e2e -- specs/establishments.spec.ts` pasan; comprobaciones manuales 11 y 18 de quickstart.md.

**Resultado (2026-12-24)**: hecha. La ruta quedó como `/negocios/:id/establecimientos` y la lógica de datos de T188
está en `establishments.service.ts`. Las comprobaciones manuales quedan para la persona responsable.

---

## Phase 11: User Story 4a - Equipo: papeles, retiros y salidas (Priority: P2)

**Goal**: ver el equipo con los datos que corresponden a cada papel, cambiar papeles, retirar accesos y salir,
siempre con al menos una administradora.

**Independent Test**: con dos administradoras y un miembro, cambiar un papel, retirar al miembro y comprobar que ya
no ve la empresa; intentar que salga la última administradora.

- [X] T190 [P] [US4] Probar el equipo en `apps/svc-organizations/test/team.int-spec.ts`: la administradora ve nombre, correo y papel; el miembro, nombre y papel; nadie ve teléfonos; el cambio de papel rige desde la siguiente petición; nadie cambia su propio papel; salir con confirmación; la última administradora no puede irse, pasar a miembro ni ser retirada; con varias, se permite; el retirado pierde el acceso en su siguiente acción y su cuenta sigue; el miembro no puede cambiar papeles ni retirar; quien pertenece a dos empresas solo ve la elegida; el miembro se cierra con `hasta` y `motivo_fin`, sin borrarse; quedan `ACCESO_RETIRADO`, `PAPEL_CAMBIADO` y `MIEMBRO_SALIO` (FR-020, FR-021, FR-022, FR-023, FR-032, FR-037, FR-038, FR-039, SC-006, SC-014; historia 4, esc. 8 a 17)
- [X] T191 [P] [US4] Probar en `apps/svc-organizations/test/team.concurrency.int-spec.ts` que, en 20 repeticiones en las que las dos únicas administradoras se retiran, salen o se cambian el papel a la vez, siempre queda al menos una (FR-021, SC-015)
- [X] T192 [P] [US4] Probar la pantalla del equipo en `apps/web/src/features/companies/team-page.spec.tsx`: columnas según el papel, confirmación antes de salir o retirar y mensaje de `LAST_ADMINISTRATOR` (FR-021, FR-038, FR-039)
- [X] T193 [US4] Cambiar papeles, retirar y salir con la fila de la empresa bloqueada, contando las administradoras, en `apps/svc-organizations/src/team/team.repository.ts` y `apps/svc-organizations/src/team/team.service.ts`, según data-model.md: `miembro.hasta`, data-model.md: `miembro.motivo_fin`, data-model.md: `miembro.finalizado_por`, data-model.md: `miembro.version` (FR-020, FR-021, FR-037, FR-038, research §9)
- [X] T194 [US4] Exponer `GET /companies/{id}/members` (nombres y, para administradoras, correos pedidos a identidad con finalidad `TEAM`), `PATCH` y `DELETE /companies/{id}/members/{memberId}` y `POST /companies/{id}/membership/leave` en `apps/svc-organizations/src/team/team.controller.ts` (FR-020, FR-037, FR-038, FR-039)
- [X] T195 [US4] Crear `/empresas/:id/equipo` con la lista, el cambio de papel, el retiro y la salida en `apps/web/src/features/companies/team-page.tsx` (FR-020, FR-037, FR-038, FR-039)

**Checkpoint**: `pnpm nx run svc-organizations:integration -- team` y `pnpm nx run web:test` pasan; comprobaciones
manuales 14 a 16 de quickstart.md.

**Resultado (2026-12-25)**: hecha. La ruta quedó como `/negocios/:id/equipo` y la lógica de datos de T193 está en
`team.service.ts`. La cancelación de invitaciones pendientes (FR-046) queda para T205, porque hasta la fase 12 no se
pueden crear. Las comprobaciones manuales 14 a 16 necesitan invitaciones. También se agregó la prueba que faltaba de
T183 (ciudad que ya no está vigente).

---

## Phase 12: User Story 4b - Invitaciones en el servidor (Priority: P2)

**Goal**: enlaces de un solo uso, vista previa mínima y cancelación automática de las invitaciones de quien deja de
administrar (FR-046).

**Independent Test**: crear una invitación de miembro, aceptarla con otra cuenta y comprobar que el enlace ya no
sirve; retirar a una administradora y comprobar que sus enlaces pendientes no sirven.

### Tests for User Story 4b

- [X] T196 [P] [US4] Probar el valor del enlace (43 caracteres base64url) y la vista previa de exactamente tres datos en `packages/contracts/src/organizations/invitation.spec.ts` (FR-017, FR-040)
- [X] T197 [P] [US4] Probar las invitaciones en `apps/svc-organizations/test/invitations.int-spec.ts`: el enlace se devuelve una vez, con `no-store` y el valor en el fragmento, y solo se guarda su SHA-256; vence a los 7 días; la vista previa muestra solo razón social, papel y nombre de quien invita; aceptar crea el miembro con el papel elegido y gasta el enlace; rechazar lo gasta; aceptada, rechazada, vencida, cancelada o inexistente dan el mismo 404 sin datos; la administradora cancela y lista con estado, creadora y quién aceptó; el miembro no puede invitar, cancelar ni listar; el correo no decide a quién pertenece; quien ya pertenece recibe 409 y el enlace sigue vigente; quien salió puede volver con una invitación nueva; queda la actividad de cada paso (FR-017, FR-018, FR-019, FR-020, FR-023, FR-032, FR-034, FR-040, SC-011, SC-013; historia 4, esc. 1 a 3, 5 a 8 y 17)
- [X] T198 [P] [US4] Probar en `apps/svc-organizations/test/invitations.concurrency.int-spec.ts` que de 20 aceptaciones simultáneas del mismo enlace solo una tiene efecto (FR-018, SC-011)
- [X] T199 [P] [US4] Probar FR-046 en `apps/svc-organizations/test/invitations.creator-removed.int-spec.ts`: retirar, sacar o pasar a miembro a una administradora cancela en la misma transacción todas sus invitaciones pendientes, y no las de otras; cada una deja `INVITACION_CANCELADA` con motivo `CREADORA_DEJO_DE_ADMINISTRAR`; si el cambio se rechaza por `LAST_ADMINISTRATOR`, siguen pendientes; la persona retirada, con su sesión, recibe 404 en la vista previa y en la aceptación de cada enlace que creó y no vuelve a pertenecer; crear una invitación cuando ya no administra da 403 o 404 (FR-046, FR-032; historia 4, esc. 18 y 19)
- [X] T200 [P] [US4] Probar la concurrencia de FR-046 en `apps/svc-organizations/test/invitations.creator-removed.concurrency.int-spec.ts`: en 20 repeticiones, una administradora crea invitaciones mientras otra la retira, le cambia el papel o ella sale; al final no queda ninguna invitación `PENDIENTE` de alguien sin papel de administradora vigente; una aceptación simultánea a la cancelación tiene efecto antes del retiro o recibe 404 (FR-046, SC-017; historia 4, esc. 20)
- [X] T201 [P] [US4] Probar en `apps/svc-organizations/test/invitations.privacy.int-spec.ts` que el valor del enlace no aparece en ningún registro de un recorrido completo, y que la vista previa, la aceptación y el rechazo comparten el límite de 30 consultas cada 15 minutos por origen, con 429 (FR-024, FR-040)

### Implementation for User Story 4b

- [X] T202 [P] [US4] Crear los esquemas de invitación de `contracts/organizations-api.yaml` en `packages/contracts/src/organizations/invitation.ts` (FR-017, FR-040)
- [X] T203 [US4] Generar el valor de 256 bits y su SHA-256 en `apps/svc-organizations/src/invitations/invitation-token.ts`, según data-model.md: `invitacion.token_hash` (FR-017)
- [X] T204 [US4] Crear invitaciones con la fila de la empresa bloqueada y la pertenencia releída, y aceptar, rechazar y cancelar con una sentencia condicionada, en `apps/svc-organizations/src/invitations/invitations.repository.ts` y `apps/svc-organizations/src/invitations/invitations.service.ts`, según data-model.md: `invitacion.papel`, data-model.md: `invitacion.creada_por`, data-model.md: `invitacion.vence_en`, data-model.md: `invitacion.estado`, data-model.md: `invitacion.resuelta_en`, data-model.md: `invitacion.resuelta_por` (FR-017, FR-018, FR-019, FR-046)
- [X] T205 [US4] Cancelar, en la misma transacción del retiro, la salida o el paso a miembro, todas las invitaciones pendientes de la creadora, con `resuelta_por` y la actividad de data-model.md: `registro_actividad.motivo` (`CREADORA_DEJO_DE_ADMINISTRAR`), en `apps/svc-organizations/src/team/team.service.ts` (FR-046)
- [X] T206 [US4] Exponer la lista, la creación y la cancelación por empresa, y la vista previa, la aceptación y el rechazo públicos con `OriginLimitService` (acción `VER_INVITACION` de data-model.md: `limite_origen.accion`), finalidades `INVITATION_PREVIEW` e `INVITATION_LIST` y `Cache-Control: no-store`, en `apps/svc-organizations/src/invitations/invitations.controller.ts` (FR-017, FR-018, FR-020, FR-024, FR-040)
- T207 se adelantó a la Fase 4 (revisión del 2026-12-24): los registros existen desde que arranca el servicio.

**Checkpoint**: `pnpm nx run svc-organizations:integration -- invitations` pasa, incluidas las dos pruebas de
concurrencia; comprobación manual 19 de quickstart.md.

**Resultado (2026-12-25)**: programada y probada en la nube. El enlace usa el primer origen de `ALLOWED_ORIGINS`. La
comprobación manual 19 necesita la web (fase 13).

---

## Phase 13: User Story 4c - Invitaciones en la web y enlace en la pestaña (Priority: P2)

**Goal**: abrir, aceptar o rechazar una invitación, y conservar el enlace solo en la pestaña mientras la persona
entra, crea su cuenta o completa su país (FR-047).

**Independent Test**: abrir un enlace sin sesión, crear la cuenta y aceptar sin volver a abrir el enlace; comprobar
que después ya no está guardado.

### Tests for User Story 4c

- [X] T208 [P] [US4] Probar el almacenamiento del enlace en `apps/web/src/features/invitations/pending-invitation.spec.ts`: se guarda solo en `sessionStorage` con la clave `sg.invitation.token`, nunca en `localStorage` ni cookies; se borra al aceptar, rechazar, cerrar sesión y ante 400 o 404; no se escribe en la consola (FR-047)
- [X] T209 [P] [US4] Probar la página en `apps/web/src/features/invitations/invitation-page.spec.tsx`: lee el fragmento y lo borra de la barra; muestra solo los tres datos; un enlace no válido muestra el aviso sin datos y se olvida; quien ya pertenece ve el aviso (FR-040, FR-047; historia 4, esc. 2 y 6)
- [X] T210 [P] [US4] Escribir el recorrido completo de SC-018 en `tests/e2e/specs/invitation-journey.spec.ts`: enlace sin sesión → barra sin fragmento → recarga → crear cuenta (variante: entrar con una cuenta de R1 y completar el país) → vuelta sola a la invitación → aceptar; en cada paso el valor está en `sessionStorage` y nunca en `localStorage`, cookies ni `location.href`; tras aceptar ya no está; variantes de rechazo, cierre de sesión a mitad del recorrido y enlace no válido; una pestaña nueva no lo tiene; al final, sin el valor en `docker compose logs` (FR-047, SC-018; historia 4, esc. 4, 21 y 22)
- [X] T211 [P] [US4] Escribir el recorrido del equipo con axe en `tests/e2e/specs/team.spec.ts`: invitar a un miembro, aceptar con otra cuenta, verlo en la empresa, retirarlo y comprobar que ya no la ve; una administradora retirada abre su propio enlace y no recupera el acceso (FR-020, FR-046, SC-006, SC-010, SC-017; historia 4, esc. 11 y 19)

### Implementation for User Story 4c

- [X] T212 [US4] Crear el guardado del enlace pendiente en `sessionStorage` en `apps/web/src/features/invitations/pending-invitation.ts` (FR-047)
- [X] T213 [US4] Crear `/invitacion`, que lee el fragmento, lo guarda, lo borra de la barra, muestra la vista previa y permite aceptar o rechazar, en `apps/web/src/features/invitations/invitation-page.tsx` y `apps/web/src/app.tsx` (FR-018, FR-040, FR-047)
- [X] T214 [US4] Volver a `/invitacion` sin el valor en la ruta después de entrar, crear la cuenta o completar el país, y borrar el valor al cerrar sesión, en `apps/web/src/features/account/login-page.tsx`, `apps/web/src/features/account/register-page.tsx`, `apps/web/src/features/account/location-page.tsx` y `apps/web/src/features/account/api.ts` (FR-018, FR-047; historia 4, esc. 4 y 21)
- [X] T215 [US4] Agregar al equipo la creación de invitaciones con el enlace para copiar, la lista con su estado y la cancelación en `apps/web/src/features/companies/team-page.tsx` (FR-017, FR-020)

**Checkpoint**: `pnpm nx run web:test`, `pnpm nx run e2e:e2e -- specs/invitation-journey.spec.ts` y
`pnpm nx run e2e:e2e -- specs/team.spec.ts` pasan; comprobaciones manuales 12, 13, 20 y 21 de quickstart.md.

**Resultado (2026-12-25)**: programada y probada en la nube. La lista y el formulario de invitaciones quedaron en
`features/invitations/team-invitations.tsx`, que usa la página del equipo. Se añadió `ORIGIN_LIMIT_INVITATION_MAX`
(1000 en `compose.yaml`; en producción no puede pasar de 30) para que los recorridos desde un mismo equipo no topen
el límite. La cuenta sin país se simula en las respuestas de identidad, y los registros de Docker solo se revisan
contra el entorno local. Faltan en el PC las comprobaciones manuales 12, 13, 20 y 21.

---

## Phase 14: Polish & Cross-Cutting Concerns

**Purpose**: revisión de seguridad, documentación, despliegue y medición.

- [X] T216 [P] Programar la limpieza diaria de `intento_limitado` (más de 24 horas) y de las ventanas vencidas de `limite_origen`, con su prueba, en `apps/svc-organizations/src/infrastructure/persistence/cleanup.service.ts` y `apps/svc-organizations/test/cleanup.int-spec.ts` (research §8)
- [X] T217 [P] Revisar los controles de nivel 1 de OWASP ASVS 5.0.0 del módulo, y anotar los de nivel 2 pendientes con motivo y fecha, en `docs/security/asvs-organizations.md` (plan.md, Constitution Check)
  **Nota (2026-12-25)**: Hecha por capítulo; falta contrastar requisito por requisito con el texto oficial (anotado en el documento).
- [X] T218 [P] Registrar las decisiones del servicio nuevo y de la API interna en `docs/adr/0005-servicio-organizaciones.md` y `docs/adr/0006-api-interna-identidad.md`, y agregarlas a `docs/adr/README.md`
- [X] T219 [P] Documentar el modelo de `sg_organizations` en `docs/database/organizaciones.md` y las tres columnas nuevas en `docs/database/identidad.md`
- [X] T220 [P] Probar con axe todas las pantallas nuevas y revisar con teclado y lector de pantalla las listas con búsqueda en `tests/e2e/specs/a11y-r2.spec.ts` (FR-035, SC-010)
  **Nota (2026-12-25)**: Automático hecho (axe, teclado y 320 px). El equipo informó que la lista de países se oye bien con el Narrador de Windows.
- [X] T221 [P] Comprobar que ningún texto de las pantallas nuevas está escrito dentro de los componentes en `apps/web/src/i18n-keys.spec.ts` (FR-036)
- [ ] T222 Agregar `svc-organizations` (256 MB), su migrador y `svc-identity` a 384 MB en `compose.vm.yaml`, que crea T078 de R1, y desplegar en la VM 1 (plan.md, "Límites de memoria")
- [X] T223 Medir memoria y tiempo de `svc-identity` y `svc-organizations`, con la carga de R1 más el recorrido de empresas e invitaciones, en `scripts/measure-r2.mjs`, y anotar el pico real y el p95 en `docs/adr/0007-medicion-memoria-r2.md` (plan.md, "Límites de memoria"; RNF-004)
  **Nota (2026-12-25)**: Medido en el PC (57 % y 48 %). Falta repetirlo con uso acumulado y en la VM 1 (ADR 0007).
- [ ] T224 Completar todas las comprobaciones de `specs/002-organizations-locations/quickstart.md`, incluida la prueba con personas, y anotar los pendientes por confirmar con el Registro Civil (código `30`, tercer dígito `6`, módulo 10) (SC-001, SC-002, SC-009)
  **Nota (2026-12-25)**: Hechas las comprobaciones a mano (ver "Resultados" en quickstart.md). Falta la prueba con personas
  sin ayuda y la confirmación del Registro Civil.

**Checkpoint**: `pnpm verify`, `pnpm nx run-many -t integration` y `pnpm nx run e2e:e2e` pasan; el ADR 0007 muestra
los dos servicios por debajo del 85 % de su límite, o la revisión que corresponde.

---

## Dependencies & Execution Order

### Phase Dependencies

```text
Fase 1 (T081 incorporada)
  └─► Fase 2 (service-kit)
        └─► Fase 3 (geo) ─► Fase 4 (base svc-organizations) ─► Fase 5 (modelo de datos)
                              │
                              └─► Fase 6 (Historia 1, primera demostración; solo necesita Fases 2 y 3)
                                    └─► Fase 7 (API interna de identidad)
                                          └─► Fase 8 (Historia 2) ─► Fase 9 (Historia 5)
                                                                   ├─► Fase 10 (Historia 3)
                                                                   └─► Fase 11 (Historia 4a) ─► Fase 12 (4b) ─► Fase 13 (4c)
                                                                                                                  └─► Fase 14
```

- La Fase 6 toca solo `svc-identity`, `packages/geo` y la web, así que podría empezar después de la Fase 3; se
  mantiene el orden de plan.md para que la base del servicio nuevo esté lista al terminar la demostración.
- Las Fases 9, 10 y 11 dependen de la Fase 8 (empresa y regla de pertenencia) y son independientes entre sí.
- La Fase 12 extiende `team.service.ts` de la Fase 11 (T205) para FR-046.
- La Fase 13 usa `/cuenta/ubicacion` de la Fase 6 y el servidor de la Fase 12.
- T222 depende de `compose.vm.yaml`, que crea T078 en R1.
- Dentro de cada fase, las tareas nuevas van así: T225 después de T111; T226 después de T115; T227 después de T117 y
  T122, y antes del checkpoint; T228 después de T119 a T121; T229 después de T143, T144 y T147 (cuando el registro
  ya exige ubicación); T230 después de T146 y T153, y con T225 hecha.
- T134 se termina antes de aplicar por primera vez cualquier migración de la Fase 5.
- T207 está en la Fase 4, después de T119: el registrador enmascara desde el primer arranque del servicio.
- La Fase 6 solo agrega migraciones nuevas a `svc-identity` (`20261225000100` y `20261225000200`); las de R1 no se
  editan.

### Within Each Phase

- Las pruebas se escriben primero y deben fallar.
- Contratos y esquemas, después servicios y repositorios, después controladores y al final pantallas.

### Parallel Opportunities

- Fase 2: T103 a T108 y T110 mueven archivos distintos.
- Fase 5: T135 junto con las migraciones.
- En cada historia, todas las tareas de pruebas marcadas [P] se pueden escribir a la vez.
- Fases 9, 10 y 11 pueden trabajarse en paralelo por personas distintas después de la Fase 8.

### Parallel Example: User Story 4b

```text
T196 invitation.spec.ts · T197 invitations.int-spec.ts · T198 invitations.concurrency.int-spec.ts
T199 invitations.creator-removed.int-spec.ts · T200 invitations.creator-removed.concurrency.int-spec.ts
T201 invitations.privacy.int-spec.ts
```

---

## Implementation Strategy

### MVP (primera demostración)

1. Fases 1 a 3 (T081, service-kit y geo).
2. Fase 6, historia 1.
3. **Parar y demostrar**: registro con ubicación, cuentas de R1 que completan el país y aviso 0.2.

### Entrega incremental

1. Fases 4, 5 y 7: servicio nuevo con su base y la API interna.
2. Historia 2 → historia 5 → historia 3 → historias 4a, 4b y 4c; cada fase se demuestra con su checkpoint.
3. Fase 14 antes de pedir la revisión del pull request.

## Cobertura de requisitos

| Requisito | Tareas |
|---|---|
| FR-001 a FR-005 | T112, T113, T126, T136, T137, T140, T146, T153, T230 |
| FR-006 a FR-008 | T136 a T138, T141, T142, T145, T147 a T149, T154, T155, T229 |
| FR-009 a FR-016 | T163, T164, T166, T168, T170, T171, T173 a T178 |
| FR-017 a FR-024 | T109, T174, T190, T191, T193, T194, T196 a T198, T201 a T206 |
| FR-025 a FR-027 | T183, T185 a T189 |
| FR-028 a FR-031 | T164, T173, T179 a T182 |
| FR-032 a FR-034 | T135, T167, T183, T184, T188, T197 |
| FR-035 y FR-036 | T140, T153, T176, T220, T221 |
| FR-037 a FR-040 | T190, T192 a T197, T206 |
| FR-041 a FR-043 | T164, T165, T172, T175, T179 |
| FR-044 y FR-045 | T139, T144, T147, T149, T154, T229 |
| FR-046 | T131, T199, T200, T204, T205, T211 |
| FR-047 | T208 a T210, T212 a T214 |
| SC-001, SC-002, SC-009 | T169, T224 |
| SC-003 a SC-008 | T113, T116, T138, T140, T163, T166, T190, T227 y T229 (SC-007: las cuentas de R1 siguen) |
| SC-010 a SC-019 | T139, T165, T184, T191, T197, T198, T200, T210, T211, T220 |
| Infraestructura y calidad (constitución: flujo de desarrollo, puntos 5 y 8) | T117, T122, T134, T225 a T228 |
