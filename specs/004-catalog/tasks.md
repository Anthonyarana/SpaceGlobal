# Tasks: Catálogo (R3)

**Input**: [spec.md](./spec.md), [plan.md](./plan.md) y [contracts/](./contracts/)
**Estado**: Aprobadas por Anthony Arana el 2026-12-27, con los ajustes de la revisión.

Cada fase termina con sus pruebas en verde y algo que ver en `https://localhost`. Las pruebas se escriben primero y se ven
fallar. La numeración empieza en T401.

**Cierre de cada fase** (su última tarea): recorrido en `tests/e2e` de las pantallas de la fase, con axe y desde 320 px
(FR-040); marcar aquí lo hecho, poner al día `plan.md`, `contracts/`,
`docs/database/` y `TRASPASO.md`, y hacer un commit sin push.

**Datos de tu PC**: ninguna tarea borra `pgdata` ni `documentos`, ni usa `docker compose down -v`. Las claves nuevas se
crean con `pnpm secrets:dev` (solo agrega las que faltan) y las bases con `pnpm db:init:catalog` y
`pnpm db:init:reservations` (se pueden repetir sin daño).

## Fase 1: `svc-catalog` y nombre público

- [x] T401 Pruebas en `apps/svc-identity` y `apps/svc-organizations`: cada token interno sirve solo para sus rutas;
  `/internal/catalog/access` da rol, verificación y establecimientos, y 404 a quien no es del negocio (FR-001)
- [x] T402 Pruebas en `apps/svc-catalog`: administra un negocio verificado; miembro 403; ajeno 404; `version` vieja 409;
  el historial de nombres solo admite insertar; el personal sin `NEGOCIOS_VER` recibe 404. Una sesión con términos
  pendientes, sin país o de una cuenta interna no pasa a las rutas del negocio, como en `svc-organizations`; lo mismo se
  prueba en `svc-reservations` en T432 (FR-001, FR-030, FR-035)
- [x] T403 Claves y base sin borrar nada: `scripts/secrets-dev.mjs`, `infrastructure/postgres/init-catalog.sh`,
  `db:init:catalog` y `scripts/check-databases.mjs`; `scripts/comprobar.ps1` avisa **al inicio** si falta una clave o una
  base, dice qué comando ejecutar y termina (FR-001)
- [x] T404 Crear `apps/svc-catalog` con su migración inicial, y sumarlo a Compose, Nginx (`/api/catalog`) y
  `comprobar.ps1` (FR-001)
- [x] T405 Tokens nuevos en `svc-identity` y puerto interno 3001 con `/internal/catalog/access` en `svc-organizations`
  (FR-001)
- [x] T406 `perfil_publico`, `nombre_publico_historial` y sus rutas en `svc-catalog`, con contratos en
  `packages/contracts` (FR-030, FR-035)
- [x] T407 `apps/web`: "Nombre público" en el negocio, nombres anteriores en el panel, y barra de progreso al cambiar de
  pantalla (FR-030, FR-035, FR-040, FR-041)
- [x] T408 Migración del aviso de privacidad nuevo en `svc-identity`, con la versión que siga a la vigente: lo publicado lo
  ve cualquiera (FR-030, FR-034)
- [x] T409 Cierre de la fase 1

**Antes de probar**: `pnpm install`, `pnpm secrets:dev` y `pnpm db:init:catalog`.
**Vas a ver**: el aviso nuevo para aceptar, "Nombre público" en tu negocio, los nombres anteriores en el panel y la barra
de progreso.

## Fase 2: fotos y logo

- [x] T410 Pruebas de imágenes en `apps/svc-catalog`: tipo por sus bytes, más de 5 MB, más de 25 megapíxeles, sin
  ubicación ni otros datos ocultos, dos tamaños, carga cortada que conserva el logo anterior; y el turno: 1 a la vez, 4
  esperan, la siguiente recibe 503 y el cuerpo no se lee antes del turno (FR-026, FR-032, FR-034)
- [x] T411 Módulo de imágenes con `sharp`, volumen `fotos`, limpieza diaria de huérfanos, cupo de subidas en Nginx y
  límite de 384 MB en Compose (FR-026, FR-032)
- [x] T412 Rutas del logo en `svc-catalog` y entrega por trozos (FR-034)
- [x] T413 `apps/web`: reducir la foto en el navegador con vista previa en `canvas`, poner y quitar el logo, e iniciales
  cuando no hay, también en la cuenta (FR-026, FR-034, FR-040)
- [x] T414 `scripts/measure-r3.mjs`: muchas fotos **subidas y vistas a la vez**; falla si `svc-catalog` pasa del 85 % de su
  memoria o se reinicia. Resultado en `docs/adr/0011` (SC-003). Medido en la PC el 2026-12-27: 61,5 %
- [x] T415 Cierre de la fase 2

**Antes de probar**: `pnpm install` y reconstruir los contenedores (`docker compose up -d --build --force-recreate`).
**Vas a ver**: el logo de tu negocio, o sus iniciales, subiendo una foto grande del celular.

## Fase 3: registrar espacios (CU-O-005)

- [x] T416 Pruebas: solo negocio verificado y establecimiento activo; tipo y aforo obligatorios; hasta 10 fotos; repetir
  una subida no duplica; otro negocio recibe 404; archivar oculta sin borrar; `version` vieja 409 (FR-001, FR-002,
  FR-003, FR-006, FR-024)
- [x] T417 Migraciones `categoria_recurso` (con su lista), `recurso`, `espacio_detalle`, `caracteristica_recurso` y
  `foto_recurso` (FR-002, FR-003)
- [x] T418 Rutas de recursos: registrar, ver, cambiar, mover de establecimiento y archivar (FR-001, FR-002, FR-006)
- [x] T419 Rutas de fotos del recurso: subir, ordenar, texto alternativo y quitar (FR-024, FR-032, FR-040)
- [x] T420 `apps/web`: "Mis recursos" y formulario de espacio con fotos, el aviso de qué no deben mostrar fotos y textos, y
  solo lectura para miembros (FR-003, FR-033, FR-040)
- [x] T421 Cierre de la fase 3

**Vas a ver**: "Mis recursos" con una sala y sus 3 fotos, en borrador.

## Fase 4: equipos, mobiliario, servicios y personal (CU-O-006)

- [x] T422 Pruebas: 50 sillas crean 50 códigos únicos por negocio; 1001 se rechaza; 1000 se guardan todas o ninguna y en
  menos de 2 minutos; dos tipos de silla son dos recursos; servicio y personal sin unidades, sin foto y sin datos de
  personas (FR-004, FR-024, SC-002)
- [x] T423 `unidad_inventario`, creación en una sola transacción y cambio de código en `svc-catalog` (FR-004)
- [x] T424 `apps/web`: formulario según la clase, lista de unidades, dibujo de la categoría cuando no hay foto y el aviso
  sobre fotos y textos (FR-004, FR-024, FR-033, FR-040)
- [x] T425 Cierre de la fase 4

**Vas a ver**: 50 sillas con sus códigos y un sonidista sin foto, con el dibujo de su categoría.

## Fase 5: inventario (CU-O-008)

- [x] T426 Prueba de **dos movimientos a la vez** sobre PostgreSQL real: entre dos bajas o salidas que juntas pasan de lo
  que hay, solo una entra y las existencias nunca son negativas (FR-005)
- [x] T427 Pruebas de movimientos: los cinco tipos, motivo de la lista, repetir el mismo id no duplica, el historial no se
  puede editar ni borrar, la nota sí se quita, y un traslado resta de lo que se ofrece (FR-005, FR-006, FR-042)
- [x] T428 `movimiento_inventario`, `nota_movimiento` y sus rutas, bloqueando la fila del recurso (FR-005, FR-042)
- [x] T429 `apps/web`: existencias, historial con nombres (pedidos a identidad) y aviso "10 están en otro local y no se
  ofrecen" (FR-005, FR-040, FR-042)
- [x] T430 Cierre de la fase 5

**Vas a ver**: una entrada de 10, una baja de 1, el historial, y el rechazo al bajar más de lo que hay.

## Fase 6: `svc-reservations`, horarios y bloqueos (CU-O-007)

- [x] T431 Pruebas de horarios: sábado 18:00 a 02:00, **domingo a lunes**, tramos que se cruzan o pasan de 24 h, abierto
  siempre; y **Galápagos** y el continente con el navegador en otra zona: se ve la hora del lugar y el bloqueo se guarda
  en el instante correcto (FR-011, FR-012)
- [x] T432 Pruebas de permisos y bloqueos: las sesiones que rechaza T402, fin antes del inicio, unidad de otro recurso, miembro 403, ajeno 404, anular sin
  borrar y horario que no cabe en una oferta publicada (FR-006, FR-010, FR-012)
- [x] T433 Claves, base y servicio sin borrar nada: `secrets-dev.mjs`, `init-reservations.sh`, `db:init:reservations`,
  `apps/svc-reservations`, Compose (256 MB), Nginx, `check-databases.mjs` y `comprobar.ps1` (FR-010)
- [x] T434 `/internal/resources/access` en `svc-catalog` y sus tokens (FR-001, FR-010)
- [x] T435 `horario_semanal`, `bloqueo`, `bloqueo_unidad`, sus rutas y `/internal/schedules/summary` (FR-010, FR-011,
  FR-012)
- [x] T436 `apps/web`: editor del horario semanal (dice qué día termina) y bloqueos (FR-010, FR-012, FR-040)
- [x] T437 Cierre de la fase 6

**Antes de probar**: `pnpm secrets:dev` y `pnpm db:init:reservations`.
**Vas a ver**: un sábado de 18:00 a 02:00 del domingo y un bloqueo por mantenimiento.

## Fase 7: publicar y catálogo público (CU-O-009)

**Diseño aprobado el 2026-12-27**: [docs/design/README.md](../../docs/design/README.md). El catálogo público es la primera
pantalla: categorías con icono y tarjetas de 4 columnas. No se muestran todavía el buscador, la búsqueda por fecha y
hora, la franja de horas, la vista Agenda, los descuentos ni los favoritos: esa guía dice cuándo llega cada uno.

- [x] T451 Estilo base en `apps/web`, en un commit propio antes de las demás tareas de esta fase: letra Figtree, logo, colores,
  formas de botones y tarjetas, y las tres cabeceras, sin cambiar lo que hace ninguna pantalla (FR-040)

- [x] T438 Pruebas de la oferta: falta cada requisito por separado y no publica; estados; pausar; precio y mínimo de horas;
  en una oferta **ya publicada**, un mínimo que no cabe en el horario se rechaza; queda registrado quién y cuándo (también el logo); sin
  unidades se pausa sola (FR-020, FR-021, FR-022, FR-024, FR-042)
- [x] T439 Prueba **de lo que nunca sale**: con dirección, razón social, RUC, establecimiento, ids de personas y de
  negocios reconocibles, ninguna respuesta pública (lista, oferta, relacionadas, fotos, errores y cabeceras) los contiene;
  y nadie cambia lo de otro negocio (FR-030, FR-031, SC-004)
- [x] T440 Prueba de **suspensión**: suspendido el negocio, la consulta siguiente ya no lo muestra en lista, oferta,
  relacionadas ni fotos; vuelve al recuperar la verificación; igual con un establecimiento desactivado; sin respuesta de
  organizaciones, 503 (FR-001, SC-005)
- [x] T441 Prueba de **"Ver más"**: ofertas visibles y ocultas intercaladas, más de 200 ocultas seguidas, misma fecha de
  publicación y publicaciones nuevas entre partes: ninguna se salta ni se repite (FR-031)
- [x] T442 `oferta_recurso`, `registro_cambio` y rutas de guardar, publicar y pausar; pausa automática en los movimientos.
  También se registra quién pone o quita el logo: el aviso de privacidad ya lo dice y desde aquí lo ve el público
  (FR-020, FR-021, FR-022, FR-023, FR-025, FR-042)
- [x] T443 `/internal/catalog/visibility` en `svc-organizations`, y lista con cursor, oferta y fotos públicas en
  `svc-catalog`, campo por campo (FR-031, FR-032, SC-004, SC-005)
- [x] T444 Límite por dirección (`limit_req`) en Nginx, con su prueba de 429 (FR-031)
- [x] T445 `apps/web`: formulario de la oferta (precio con impuestos, mínimo de horas, cancelación y aviso de textos) y
  publicar o pausar (FR-020, FR-023, FR-025, FR-033, FR-040)
- [x] T446 `apps/web`: catálogo sin sesión con "Ver más", página de la oferta, logo, "Reservar" que pide entrar y vuelve, y
  avisos si no responde organizaciones o no hay horario (FR-023, FR-025, FR-031, FR-040)
- [x] T447 Cierre de la fase 7

**Vas a ver**: publicas, lo ves en una ventana privada, suspendes el negocio desde el panel y desaparece.

## Fase 8: cierre

- [X] T448 Recorrido completo de punta a punta en `tests/e2e`, en celular desde 320 px, con accesibilidad, textos en archivos de idioma y
  siluetas de carga (FR-040, FR-041)
- [X] T449 Repetir `measure-r3.mjs` con fotos públicas: muchas subidas y vistas a la vez bajo el 85 %, y catálogo y oferta
  en menos de 2 s en el percentil 95 (SC-003)
- [X] T450 `docs/database/`, `docs/security/`, guía de arranque, respaldo del volumen `fotos` anotado en T079 de R1, lista
  a mano con el tiempo de publicar un espacio, `comprobar.ps1 -Pantalla` en tu PC y cierre de R3 (SC-001, SC-003)

**Cierre (2026-12-28)**: en el PC de Anthony, `comprobar.ps1 -Pantalla` dio TODO BIEN en `3665f45` (integración 275, 179,
157 y 41; 196 recorridos, ninguno inestable), `measure-r3.mjs` dio CUMPLE (ADR 0011) y la lista a mano está hecha
([checklists/manual.md](./checklists/manual.md)). Los tiempos de SC-001 y SC-002 no se midieron: quedan para la prueba con
personas (T224 de R2).

**Vas a ver**: todo junto, `RESULTADO: TODO BIEN` y la lista para probar a mano.

## Cobertura

Cada FR y SC de la especificación tiene al menos una tarea (números sin la T).

| Requisito | Tareas | Requisito | Tareas |
|---|---|---|---|
| FR-001 | 401, 402, 403, 404, 405, 416, 418, 434, 440 | FR-002 | 416, 417, 418 |
| FR-003 | 416, 417, 420 | FR-004 | 422, 423, 424 |
| FR-005 | 426, 427, 428, 429 | FR-006 | 416, 418, 427, 432 |
| FR-010 | 432, 433, 434, 435, 436 | FR-011 | 431, 435 |
| FR-012 | 431, 432, 435, 436, 438 | FR-020 | 438, 442, 445 |
| FR-021 | 438, 442 | FR-022 | 438, 442 |
| FR-023 | 442, 445, 446 | FR-024 | 416, 419, 422, 424, 438 |
| FR-025 | 442, 445, 446 | FR-026 | 410, 411, 413 |
| FR-030 | 402, 406, 407, 408, 439 | FR-031 | 439, 441, 443, 444, 446 |
| FR-032 | 410, 411, 419, 443 | FR-033 | 420, 424, 445 |
| FR-034 | 408, 410, 412, 413 | FR-035 | 402, 406, 407 |
| FR-040 | 407, 413, 419, 420, 424, 429, 436, 445, 446, 448 | FR-041 | 407, 448 |
| FR-042 | 427, 428, 429, 438, 442 | SC-001 | 450 |
| SC-002 | 422 | SC-003 | 414, 449, 450 |
| SC-004 | 439, 443 | SC-005 | 440, 443 |
