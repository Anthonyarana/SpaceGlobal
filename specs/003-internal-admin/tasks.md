# Tasks: Administración interna y aprobación de negocios

**Input**: [spec.md](./spec.md) y [plan.md](./plan.md)

Cada fase termina con sus pruebas en verde y se puede mostrar. **[P]**: se puede hacer en paralelo. Las pruebas se escriben
primero. La numeración empieza en T301 para no repetir las de R1 y R2.

**Documentación de cada fase**: antes del commit se marcan aquí las tareas hechas, con una nota si algo cambió, y se
actualizan `plan.md` (decisiones y modelo), `contracts/` y `docs/database/`. Un cambio en lo que el sistema debe hacer se
pregunta primero y se anota en `spec.md`.

## Phase 1: Roles y permisos en la base de datos

**Goal**: el sistema sabe qué puede hacer cada cuenta, y los dos servicios lo comprueban.

- [X] T301 Escribir la migración de `permiso`, `rol_permiso`, los tres roles, `tipo_usuario` `INTERNO` y la sesión de 8 horas, en `apps/svc-identity/prisma/` (FR-001, FR-002, FR-012)
- [X] T302 [P] Probar la migración: roles y permisos iguales a la tabla de FR-002, y el servicio no puede modificarlos (FR-002)
- [X] T303 [P] Agregar tipo de cuenta y permisos a los contratos de `me` y `verify`, en `packages/contracts/` y `contracts/identity-api-r2b.yaml`
- [X] T304 Calcular los permisos vigentes en cada consulta y devolverlos en `GET /me` y `/internal/sessions/verify`; una cuenta interna no necesita país (FR-003, FR-004)
- [X] T305 Dar 8 horas a la sesión de una cuenta interna, con su prueba (FR-012)
- [X] T306 Crear la protección por permiso en los dos servicios: 404 sin permiso, y separación entre cuentas internas y de clientes (FR-005, FR-006)
- [X] T307 [P] Probar que ninguna operación de clientes acepta una cuenta interna, y que el registro público no crea roles internos (FR-006, FR-007)

**Checkpoint**: las pruebas de R1 y R2 siguen pasando sin cambios.

**Nota (2026-12-25)**: hecha. De las pruebas anteriores se ajustaron solo las que describían el modelo viejo: la lista
de tablas y de roles (`foundation`), la respuesta de `verify` (`internal-api`) y el armado de la guarda (`session.spec`).
`contracts/identity-api-r2b.yaml` quedó en `specs/003-internal-admin/contracts/`.

## Phase 2: Primer administrador general y entrada al panel (US1)

**Goal**: el primer administrador activa su cuenta y entra a `/interno`.

- [X] T308 Escribir la migración de `activacion_cuenta` (FR-009)
- [X] T309 [P] Probar la activación: un solo uso, vence a las 48 horas, una nueva anula la anterior, y el valor no aparece en los registros (FR-009)
- [X] T310 Programar `POST /activations/check` y `POST /activations`, con límite por origen (FR-009, FR-013)
- [X] T311 Crear el comando del primer administrador y probar que se niega si ya hay uno activo (FR-007)
- [X] T312 Crear `/activar`, reutilizando el manejo del enlace de invitación de R2 (FR-009)
- [X] T313 Crear `/interno` con su menú según permisos, y enviar ahí a las cuentas internas al entrar (FR-005)
- [X] T314 [P] Escribir el recorrido: activar, entrar, y un cliente que abre `/interno` ve "página no encontrada" (US1)

**Checkpoint**: Anthony crea su administrador general en su PC y entra al panel.

**Nota (2026-12-25)**: programada. Se agregó `GET /panel` (la entrada que responde 404 a quien no es del personal), la
prueba `routes.spec.ts` en los dos servicios y el 404 sin `Origin` en rutas del personal. El recorrido T314 simula la
activación y el panel para no crear un administrador en la base local. De las pruebas anteriores se ajustaron la lista
de tablas (`foundation`) y los límites por defecto (`config.spec`, `origin-limit.spec`). Falta el checkpoint en el PC.

**Revisión (2026-12-26)**: con la base lenta, las transacciones se rendían a los 2 segundos con un error 500. En los dos
servicios esperan ahora hasta 5, y si no alcanza se responde 503 (`busy-database.int-spec.ts`, `problem.filter.spec.ts`).
En el PC pasó todo en `d4c65e6` (203 y 128 de integración, 124 recorridos) y Anthony entró al panel: checkpoint hecho.
Si el único administrador general olvida su contraseña no hay forma de recuperarla: conviene tener dos (fase 3).

## Phase 3: Cuentas internas (US2)

**Goal**: crear cuentas, dar y quitar roles, y desactivar.

- [X] T315 [P] Probar con concurrencia que siempre queda un administrador general, también si dos se desactivan entre sí (FR-010, SC-004)
- [X] T316 [P] Probar que quitar un rol o desactivar rige en la siguiente petición, en los dos servicios (FR-004, SC-005)
- [X] T317 Programar listar, crear y generar otro enlace (FR-008, FR-009, FR-014)
- [X] T318 Programar roles, desactivar y reactivar, con motivo de la lista y sin poder cambiarse a uno mismo (FR-010, FR-011, FR-031)
- [X] T319 Registrar cada acción con su responsable (FR-026)
- [X] T320 Crear `/interno/cuentas` (FR-008, FR-014)
- [X] T321 [P] Escribir el recorrido de la historia 2, con axe y a 320 px (US2, FR-028)

**Nota (2026-12-26)**: programada. Además de lo listado: el comando `--recuperar` para el único administrador, la columna
`credencial.invalidada_en` y que un acceso simultáneo a una desactivación no deje una sesión viva. El recorrido T321
simula las cuentas internas para no crearlas en la base local; el servidor se prueba en `staff-accounts.int-spec.ts`.
Comprobada en el PC en `8199a9e` (TODO BIEN).

**Revisión (2026-12-26)**, tres arreglos: el enlace recién creado se conserva en `/interno/cuentas` al cambiar otra cuenta;
las pruebas de integración de identidad comparten la clave de cifrado, porque comparten la base y su resultado dependía
del orden de los archivos; y el recorrido de accesibilidad de R2 tiene 3 minutos de límite.

## Phase 3B: Roles y permisos desde el panel (US7)

**Goal**: el administrador general crea un rol, elige sus permisos y lo asigna. Agregada el 2026-12-26.

- [X] T349 Escribir la migración: `activo` y `version` en `rol`, `ROLES_ADMINISTRAR`, permisos reservados, acceso del servicio y las reglas de la base (FR-033 a FR-037)
- [X] T350 [P] Probar en la base: `ADMIN_GENERAL` y `CLIENTE` no cambian, un permiso reservado no llega a otro rol, un rol no se borra y uno desactivado no se asigna (FR-034, FR-035, FR-037, SC-009)
- [X] T351 [P] Probar que cambiar los permisos de un rol rige en la siguiente petición en los dos servicios, y dos cambios a la vez (FR-036)
- [X] T352 Programar listar, crear, cambiar, desactivar y reactivar roles, con su registro (FR-033 a FR-037)
- [X] T353 Crear `/interno/roles`, y usar los roles activos en `/interno/cuentas` (FR-033, FR-036)
- [X] T354 Mostrar en `/interno` las cuentas internas activas (FR-038). Los negocios se suman en T338
- [X] T355 [P] Escribir el recorrido de la historia 7, con axe y a 320 px (US7, FR-028)

**Nota (2026-12-26)**: programada y probada en la nube. Falta comprobarla en la PC de Anthony, incluido que la migración
coincide con `schema.prisma`.

**Revisión (2026-12-26)**, cuatro arreglos: cambiar un rol se guarda con la versión que se abrió, para no pisar el cambio
de otra persona; el nombre se compara igual que en la base ("_", "%" y "\\" son letras) y no admite caracteres invisibles;
en `/interno/cuentas`, un rol desactivado mientras se elegía deja de enviarse; y dos pruebas ya no suponen que solo
existen cuatro roles.

**Checkpoint**: Anthony crea el rol "Supervisor" con dos permisos y comprueba que solo permite eso.

## Phase 4: Documentos del negocio (US3)

**Goal**: el propietario envía sus documentos y ve el estado.

- [x] T322 Escribir la migración de los estados nuevos, `version`, `documento_proveedor` y `decision_proveedor`, con permisos de solo inserción donde corresponde (FR-020)
- [x] T323 [P] Escribir `contracts/organizations-api-r2b.yaml` y los esquemas Zod de documentos y revisión
- [x] T324 Crear `FileStore` en volumen: cifrado, escritura completa o nada, y clave propia en `/run/secrets` (FR-017, SC-007)
- [x] T325 [P] Probar `FileStore`: el archivo no se puede leer ni cambiar por otro, y un corte a la mitad no deja restos (FR-017)
- [x] T326 [P] Probar los tipos de archivo: PDF, JPG y PNG válidos; extensión falsa, dañado y más de 5 MB rechazados (FR-016)
- [x] T327 Programar cargar, reemplazar, ver y enviar, con límite por cuenta y máximo dos subidas a la vez (FR-015, FR-016, FR-024)
- [x] T328 Permitir 5 MB en Nginx solo en la ruta de documentos; el resto sigue en 64 KB
- [x] T329 Publicar el aviso de privacidad 0.3 y mostrarlo antes de la primera carga, con constancia (FR-019)
- [x] T330 Crear `/negocios/:id/verificacion` (US3, FR-021, FR-025)
- [x] T331 [P] Escribir el recorrido de la historia 3, también como miembro del negocio, con axe y a 320 px (US3)

Fase 4 programada y probada en la nube. Sin revisar ni probar en el PC: faltan Docker, Nginx (límite de 5 MB), el
volumen con usuario sin root y la comprobación de que la migración coincide con `schema.prisma`. Antes de
`comprobar.ps1` hay que ejecutar `pnpm secrets:dev`.

**Revisión (2026-12-26)**, cuatro arreglos. La comprobación en el PC de `25ce361` falló por los dos primeros:

- Sin `organizations-files-key`, Docker crea en su lugar una carpeta vacía. `pnpm secrets:dev` la reconoce y crea la clave;
  `comprobar.ps1` empieza por `secrets-dev.mjs --check` y avisa al inicio.
- Una carga rechazada antes de leerse recibe primero el archivo completo y después responde; si no, la conexión se
  cortaba y no llegaba el motivo.
- Nginx guarda cada documento en `/tmp` (parte de sus 64 MB) antes de comprobar la sesión: ahora admite 6 cargas a la vez
  y 3 por dirección, y las descargas pasan sin guardarse.
- La web pide esperar si Nginx rechaza por ese límite.

Probado en la nube con Nginx 1.24 y la misma configuración: 138 recorridos.

**Registro (2026-12-26)**, a pedido de Anthony: marcar la aceptación abre una ventana con los términos y el aviso de
privacidad, y "Acepto" se activa al final del texto; `/terminos` muestra los vigentes. Regla en FR-005 y FR-006 de R1.

## Phase 6B: Textos legales desde el panel (US8)

**Goal**: el administrador general publica una versión nueva y cada persona la acepta al entrar. Agregada el 2026-12-26. Anthony pidió hacerla
antes de la fase 5.

La ventana de aceptación ya existe en el registro (`apps/web/src/features/account/terms-dialog.tsx`) y se reutiliza aquí.

- [x] T356 Escribir la migración: borradores, quién publicó y cuándo, permiso reservado, y las reglas que impiden cambiar o borrar una versión publicada (FR-039, FR-040)
- [x] T357 [P] Probar en la base que una versión publicada y una constancia no cambian ni se borran, y dos publicaciones a la vez (FR-040, FR-042)
- [x] T358 Programar listar con cantidades, guardar el borrador y publicar, con su registro (FR-039 a FR-041)
- [x] T359 Programar que una sesión con términos o aviso pendientes solo pueda leerlos, aceptarlos o salir (FR-041)
- [x] T360 Crear `/interno/textos-legales`, con vista previa y confirmación (US8, FR-043)
- [x] T361 Mostrar la ventana al entrar cuando haya textos nuevos (FR-041)
- [x] T362 [P] Escribir el recorrido de la historia 8, con axe y a 320 px (US8, FR-028)

Programada el 2026-12-26. Falta comprobarla en el PC de Anthony.

**Revisión (2026-12-26)**, cuatro arreglos en el editor de `/interno/textos-legales`: cerrarlo conserva lo escrito y salir de la
página pide confirmar; si la sesión vence, la página sigue abierta para poder guardar después; se guarda sobre la versión del
borrador que se abrió, para no pisar el de otra persona sin avisar; y "Lista" no marca las líneas en blanco. Los 150
recorridos pasaron también con textos propios ya publicados en la base.

**Checkpoint**: Anthony publica unos términos de prueba y una cuenta inventada debe aceptarlos al entrar.

## Phase 5: Revisión y decisión (US4)

**Goal**: el agente revisa, el gerente decide y el propietario ve el resultado.

- [x] T332 [P] Probar todas las transiciones de FR-020, permitidas y prohibidas, y cada fila de la tabla de permisos (FR-002, FR-020, SC-003)
- [x] T333 [P] Probar dos decisiones a la vez, y una decisión después de corregir el RUC (FR-024)
- [x] T334 Programar la lista y el detalle, registrando cada consulta de documentos antes de entregarlos (FR-018, SC-006)
- [x] T335 Programar aceptar, observar y terminar la revisión (FR-020, FR-021)
- [x] T336 Programar aprobar, rechazar, suspender y reactivar (FR-020 a FR-023)
- [x] T337 Ajustar la corrección del RUC: vuelve a pendiente salvo si está suspendido (FR-020, FR-023)
- [x] T338 Crear `/interno/negocios` y su detalle, y agregar al resumen de `/interno` los negocios por revisar y por decidir (FR-038)
- [x] T339 [P] Escribir el recorrido completo: enviar, observar, corregir, aceptar, aprobar y suspender (US4)

**Checkpoint**: un negocio llega a "Verificado" con tres personas distintas.

Programada el 2026-12-26 y probada solo en la nube. Sin revisar ni probar en el PC: faltan Docker, Nginx y la
comprobación de que la migración coincide con `schema.prisma`. Con FR-023 ampliado, T337 marca el negocio suspendido
que cambia sus datos. El recorrido de T339 en navegador es del lado del personal, con respuestas simuladas; el envío del
dueño está en `verification.spec.ts` y la cadena completa con las tres personas en `test/reviews.int-spec.ts`.

**Revisión (2026-12-26)**, cuatro arreglos: queda registrado quién abre la lista y los datos de un negocio; el personal no ve
los que nunca enviaron documentos; el dueño no ve la revisión a medias; y un rol que revisa o decide incluye ver los
negocios. Probada con los dos servicios reales, Nginx y tres navegadores; falta comprobarla en el PC.

## Phase 6: Historial, bloqueo de clientes y cierre (US5, US6)

- [x] T340 [P] Probar la búsqueda por correo exacto y el bloqueo: cierra sesiones, impide entrar y no borra nada (FR-029 a FR-032)
- [x] T341 Programar buscar, bloquear y desbloquear, y el aviso al entrar con la contraseña correcta (US6)
- [x] T342 Programar los dos historiales con filtros y páginas (FR-026, FR-027)
- [x] T343 Crear `/interno/clientes` y `/interno/historial` (US5, US6)
- [x] T344 [P] Escribir los recorridos de las historias 5 y 6, con axe y a 320 px
- [x] T345 Agregar a la limpieza diaria los archivos sin registro y las activaciones vencidas (ya lo hacía: no se agregó nada)
- [x] T346 [P] Actualizar `docs/`: base de datos, ADR de permisos y de archivos, y revisión ASVS del módulo
- [x] T347 Medir memoria y tiempo con subidas de 5 MB (SC-008; plan.md, "Memoria"). Medido en el PC el 2026-12-27: panel en 37 ms (p95), identidad 56,7 % y organizaciones 74,5 %, después de entregar los documentos por trozos (ADR 0010)
- [x] T348 Hacer las comprobaciones a mano: una por historia, con tres personas, y tomar los tiempos (SC-001, SC-002). Lista en [checklists/manual.md](./checklists/manual.md)

**Programada (2026-12-27)**: T340 a T346. T347 y T348 los hace Anthony.

**Revisión (2026-12-27)**: otra conversación la probó con los dos servicios reales y corrigió cuatro errores de pantalla:

1. Si otra persona ya había bloqueado la cuenta, "Sí, bloquear" se convertía en "Sí, desbloquear" y otro clic la
   desbloqueaba. Ahora la confirmación se cierra y se avisa.
2. En el historial no se podía escribir una fecha con el teclado. Ahora se consulta solo con la fecha completa.
3. Al vencer la sesión se pedía "Inténtalo de nuevo". Ahora se dice qué pasó y se conserva el motivo.
4. Tras bloquear o desbloquear, el foco se perdía. Ahora vuelve al botón de la cuenta.

En el PC, todo bien en `6c9d5e3` (2026-12-27).

**Filtros del historial (2026-12-27)**: a pedido de Anthony, por cargo o nivel y por país, provincia y ciudad del negocio,
y abre solo con los cambios (FR-027 y FR-044). En el PC, bien en `81f4d97`: 268 y 172 de integración y 166 recorridos. Dos
pruebas de la web se quedaron sin tiempo con el PC cargado; repetidas solas pasaron todas, y ahora esperan 15 s y no 5.

**R2B cerrado (2026-12-27).** Falta que un integrante lo revise y apruebe antes de pasar a `develop`.

## Orden

Las fases van en orden: 1, 2, 3, 3B, 4, 6B, 5 y 6. La 1 es la base de todas; la 4 no depende de la 3, pero la 5 necesita las dos.
La 6B usa solo las fases 1 a 4.
