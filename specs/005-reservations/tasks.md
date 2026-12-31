# Tasks: Reservas (R4)

**Input**: [spec.md](./spec.md), [plan.md](./plan.md) y [contracts/](./contracts/)
**Estado**: aprobadas por Anthony Arana el 2026-12-28, con los ajustes de la revisión.

Cada fase termina con sus pruebas en verde y algo que ver en `https://localhost`. Las pruebas se escriben primero y se ven
fallar. La numeración empieza en T501. Las fases son las de `plan.md`; la 4 y la 6 van partidas en dos.

**Cierre de cada fase** (su última tarea): recorrido en `tests/e2e` de lo nuevo, con axe y desde 320 px; textos en archivos
de idioma, siluetas de carga y "negocio"; marcar aquí lo hecho, poner al día `plan.md`, `contracts/`, `docs/database/` y
`TRASPASO.md`, y un commit sin push. Los recorridos **no dejan** en la base local ofertas publicadas, horarios guardados ni
reservas sin terminar, tampoco si fallan a medias: el catálogo revisa 200 por parte y lo oculto acumulado lo dejaría vacío.

**Pruebas anteriores**: si una fase cambia algo que ya se probaba, se ajusta la prueba a lo nuevo en esa misma fase y se dice
cuál. Se sabe de dos: el tablero de ejemplo de la portada (fase 1) y "Las reservas todavía no están disponibles" en
`r3-journey.spec.ts` y `catalog.spec.ts` (fase 4A).

**Pieza nueva** (contenedor, volumen, clave o base): la misma tarea actualiza `compose.yaml`, `scripts/secrets-dev.mjs`,
`db:init`, `scripts/check-databases.mjs`, `scripts/comprobar.ps1`, `scripts/measure-r3.mjs`, CI, README y el `.gitignore`
del Prisma generado, según lo que toque.

**Datos de tu PC**: ninguna tarea borra `pgdata`, `documentos`, `fotos` ni `eventos`, ni usa `docker compose down -v`. No se
editan migraciones aplicadas. Antes de probar una fase marcada **con migración**, haz la copia (T505).

## Fase 1: buscador sin fecha

- [x] T501 Pruebas en `svc-organizations` y `svc-catalog`: `/internal/catalog/places` da solo establecimientos activos y
  verificados; filtros por ciudad, categoría, capacidad o cantidad y rango de precio, solos y juntos; filtros inválidos 400;
  un suspendido no sale; "Ver más" no salta ni repite; sin organizaciones, 503 (FR-001)
- [x] T502 `/internal/catalog/places` y los filtros en `GET /public/offers`, en SQL, con el límite de R3 y sus contratos en
  `packages/contracts` (FR-001, FR-007)
- [x] T503 `apps/web`: buscador en píldora en la portada, sin fecha todavía, con resultados reales y aviso si no hay nada;
  se quita el tablero de ejemplo (FR-007, FR-040)
- [x] T504 Sacar de Git los generados de Prisma de `svc-reservations` **sin borrarlos del disco** (`git rm --cached`) y
  agregarlos a `.gitignore` (arreglo de R3)
- [x] T505 Guía y script de la copia de la base (`pg_dumpall` a `out/`, fuera de Git) sin mostrar claves, y **comprobar que se
  restaura** en un PostgreSQL temporal con volumen propio: mismas bases y mismo número de filas por tabla. La copia lleva
  datos cifrados y huellas de contraseñas: no se comparte (arreglo previo a las migraciones)
- [x] T506 Cierre de la fase 1

**Vas a ver**: en la portada eliges Quevedo y "Salas" y salen solo esas; con un precio máximo bajo, ninguna.

## Fase 2: disponibilidad y precio (con migración)

- [x] T507 Pruebas de la función de precio en `packages/contracts`: media hora a media hora, descuento solo en sus días y
  franja, cruce de medianoche y de día, cantidad, un solo redondeo, el desglose suma el total, nunca supera el precio
  publicado; el ejemplo de $17 (FR-005, FR-006)
- [x] T508 Pruebas de la cuadrícula y la cotización: libre, con descuento y ocupada; horario, bloqueos, mínimo, 24 h,
  anticipación y 90 días en la zona del lugar, Galápagos incluida; no publicada 404 (FR-002, FR-003, FR-004, SC-005)
- [x] T509 Pruebas de ajustes y descuento: 2 h a 7 días; 0 a 2 h de 30 en 30; 3 % y 60 % se rechazan; solo una
  administradora de un negocio verificado cambia (`booker` lo dice); `version` vieja 409 (FR-022, FR-023)
- [x] T510 Función de precio; columnas de descuento en `oferta_recurso`; `reservas.ajuste_negocio` (FR-005, FR-022, FR-023)
- [x] T511 Llamada de reservas a organizaciones para saber el papel, con su token (pieza nueva) y las rutas
  `booking-settings` (FR-023)
- [x] T512 `/reservations/internal/availability` para un recurso y, en el catálogo, `availability` y `quote` públicas con
  límite en Nginx (FR-002, FR-003, FR-004, FR-007)
- [x] T513 `apps/web`: en la oferta, el descuento; en el negocio, anticipación y tiempo libre; en la ficha, días, cuadrícula
  (con texto además de color; amarillo solo la hora ociosa), total y desglose, y qué regla no se cumple (FR-004, FR-005,
  FR-022, FR-023, FR-040)
- [x] T514 Cierre de la fase 2

**Antes de probar**: copia, `pnpm secrets:dev` y reconstruir.
**Vas a ver**: pones 30 % de 14 a 16, eliges de 13 a 15 en una sala de $10 y ves $17 con su desglose.

## Fase 3: búsqueda con fecha

- [x] T515 Pruebas: fecha, inicio y fin van juntos; solo lo reservable (horario, bloqueos, mínimo, anticipación, 90 días);
  ordenado por total e id; el total en SQL **es igual** al de la función; unidades ocupadas se descuentan de las ofrecidas
  hoy, sin contar dos veces; fin al día siguiente; Galápagos; tandas de 100, hasta 200, sin saltar ni repetir; sin reservas,
  503 y la búsqueda sin fecha sigue (FR-001, FR-002, FR-014)
- [x] T516 `availability` para hasta 100 recursos y el total y orden en SQL en el catálogo (FR-001, FR-002, FR-005)
- [x] T517 `apps/web`: fecha y horas en el buscador, total en cada tarjeta, "termina al día siguiente", sugerencia cuando no
  hay nada y hasta 5 partes vacías seguidas antes de "Ver más" (FR-001, FR-007, FR-040)
- [x] T518 `measure-r3.mjs`: 5000 ofertas en la copia aparte; búsqueda con fecha y cuadrícula en menos de 2 s (p95) y
  memoria bajo el 85 %. Se repite en T566 con muchas reservas (SC-003). *Guion listo y tiempos medidos sin Docker
  (2026-12-29). Medición en el PC, 2026-12-29: **CUMPLE**; búsqueda con fecha 142 ms, cuadrícula
  45 ms (p95), memoria más alta 69,1 %*
- [x] T519 Cierre de la fase 3

**Vas a ver**: bloqueas una sala y deja de salir al buscar esa hora; las demás salen de la más barata a la más cara.

## Fase 4A: guardar 15 minutos sin dobles (con migración)

- [x] T520 Pruebas **primero, en PostgreSQL real**: **50 a la vez sobre el mismo horario guardan exactamente uno**, repetido
  varias veces; 5 proyectores y dos pedidos de 3 a la vez; unidades cruzadas en distinto orden sin trabarse; la base rechaza
  el cruce aunque se salte el servicio; bloqueo y guardado a la vez, entra uno; tiempo libre por delante y por detrás;
  medianoche (FR-002, FR-011, SC-001)
- [x] T521 Pruebas de guardar: vence a los 15 min y queda "Vencida"; la consulta ya lo trata como libre; repetir el mismo id
  no crea otro; precio cambiado `PRICE_CHANGED`; aforo y existencias; propio negocio, cuenta interna y negocio suspendido
  rechazados; anticipación y 90 días; sin otro servicio 503 sin guardar; lo guardado no cambia si cambia la oferta o el
  ajuste (FR-004, FR-010, FR-014, FR-016, FR-020, FR-021)
- [x] T522 Migración: `reserva`, `reserva_historial` (solo inserción), `control`, `asignacion_recurso` con `btree_gist` y la
  exclusión, disparadores contra bloqueos y permisos por tabla (FR-011, FR-016, FR-030)
- [x] T523 `/catalog/internal/offers/bookable` y `/organizations/internal/reservations/booker` (FR-012, FR-021)
- [x] T524 `POST /bookings`: turnos en el orden del plan, ids fijos para lo que no tiene código, datos congelados, y barrido
  cada 30 s que vence en PostgreSQL (FR-002, FR-010, FR-011, FR-016)
- [x] T525 `apps/web`: "Reservar" pide entrar, guarda, muestra el tiempo que falta, y si alguien lo tomó lo dice y ofrece
  otros horarios; la cuadrícula lo muestra ocupado (FR-010, FR-014, FR-040)
- [x] T526 Cierre de la fase 4A. *Recorridos con axe y pruebas en PostgreSQL real pasados en la nube (2026-12-29); falta
  probarlo en el PC con `scripts/comprobar.ps1`, que además hace la comprobación de diferencias de Prisma*

**Antes de probar**: copia y reconstruir.
**Vas a ver**: dos navegadores eligen la misma hora y pulsan "Reservar": entra uno; al otro se le avisa.

## Fase 4B: un guardado por persona y "Mis reservas"

- [x] T527 Pruebas: un solo guardado activo aun con peticiones a la vez; elegir otro suelta el anterior solo si se consigue el
  nuevo; el 11.º de la hora da `HOLD_LIMIT` con cuánto falta; lo ajeno 404; próximas y pasadas (FR-010, FR-030, FR-031,
  SC-005)
- [x] T528 Pruebas de horario y bloqueos: bloquear o quitar una hora reservada se rechaza y muestra cuáles; el tiempo libre no
  cuenta; lo vencido no estorba (FR-024)
- [x] T529 Índice único, límite por hora, `GET /bookings`, detalle y rechazo `BOOKED` en horario y bloqueos (FR-010, FR-024,
  FR-030, FR-031)
- [x] T530 `apps/web`: "Mis reservas" y detalle con estado e historial; en horario y bloqueos, las reservas que estorban
  (FR-024, FR-030, FR-040)
- [x] T531 Cierre de la fase 4B. *Recorridos con axe (198 de 198, también a 320 px) y pruebas en PostgreSQL real pasados en la
  nube (2026-12-29); falta probarlo en el PC con `scripts/comprobar.ps1`*

**Vas a ver**: tu horario guardado en "Mis reservas"; al bloquear esa hora en el negocio dueño, no deja y dice cuál estorba.

## Fase 5: permiso antes de cambiar

- [x] T532 Pruebas de `changes/prepare` y `finish`: cada caso de la tabla del plan; **dos a la vez** (cambio y guardado) no
  se cruzan; la veda vence sola en 60 s; el otro servicio abandona a los 15 s; `finish` repetido; sin reservas 503 y nada
  cambia; turnos compartidos y exclusivos sin trabarse (FR-011, FR-024)
- [x] T533 Pruebas del cambio de unidad: baja, salida, ajuste o traslado de una unidad apartada con otra libre pasa la
  reserva y queda en el historial; sin otra libre se rechaza; igual al bajar la cantidad de un servicio (FR-011, FR-024)
- [x] T534 `prepare` y `finish` en reservas, con la versión comprobada al guardar (FR-011, FR-024)
- [x] T535 `svc-catalog` pide permiso antes de editar aforo, establecimiento o cantidad, mover, dar de baja y archivar (FR-024)
- [x] T536 `svc-organizations` pide permiso antes de desactivar un establecimiento o cambiar su zona, con token y llamada
  nuevos (pieza nueva); corregir la dirección sigue libre (FR-024)
- [x] T537 `apps/web`: en cada pantalla afectada, las reservas que estorban y el aviso si no responde reservas (FR-024, FR-040)
- [x] T538 Cierre de la fase 5

**Antes de probar**: `pnpm secrets:dev` y reconstruir.
**Vas a ver**: con un horario guardado intentas archivar la sala y no deja; pausar la oferta sí.

## Fase 6A: pago simulado y confirmación (con migración)

- [x] T539 Pruebas de `svc-finance`: un solo cobro aprobado por reserva aun a la vez; repetir un intento devuelve su
  resultado; tras un rechazo, otro intento vale; `close` devuelve aprobado o deja cerrado, y **un cobro que llega después de
  cerrar se rechaza**; solo reservas puede llamar (FR-013, SC-002)
- [x] T540 Pruebas en reservas: **pagar 10 veces, también a la vez, deja una reserva y un pago**; rechazado sigue guardado;
  vencido no se cobra; respuesta perdida y el barrido la termina; **cobro que llega tarde** contra el vencimiento, en ambos
  órdenes; sin finanzas el horario sigue apartado; pausada, no verificada o establecimiento inactivo antes de cobrar: no se
  cobra y se suelta; si pasa durante el cobro, devolución anotada; no se suelta ni cambia un guardado con pago en curso
  (FR-010, FR-012, FR-013, FR-015, FR-026, SC-002)
- [x] T541 `apps/svc-finance` con base `sg_finance`, esquema `pagos`, rutas internas y pasarela simulada detrás de una
  interfaz; claves, `db:init:finance`, 256 MB y todo lo de "Pieza nueva". Sin ruta en Nginx: solo la red interna (FR-013)
- [x] T542 Pago en curso, confirmación condicionada, `close` antes de soltar, comprobación en el barrido, texto aceptado y
  `reservas.evento_outbox` con `booking.refund-due` (se entrega en la fase 9) (FR-012, FR-013, FR-015)
- [x] T543 `apps/web`: condiciones, cancelación, "Leí las reglas del lugar y las acepto", aviso de que el negocio verá nombre
  y correo, pagar aprobando o rechazando (sin tarjeta) y "comprobar pago" (FR-013, FR-015, FR-040)
- [x] T544 Cierre de la fase 6A, con la medición de memoria

**Antes de probar**: copia, `pnpm install`, `pnpm secrets:dev`, `pnpm db:init:finance` y reconstruir.
**Vas a ver**: pagas y queda "Confirmada"; con doble clic, una sola; rechazado, sigue guardada.

## Fase 6B: dirección, historial y privacidad (con migración)

- [x] T545 Pruebas: dirección solo confirmada o completada y solo a quien reservó, con acceso registrado y sin copiarla;
  "Completada" al terminar; historial con fecha y quién, que no se edita ni borra; ninguna ajena (FR-017, FR-030, FR-031,
  SC-005)
- [x] T546 `/organizations/internal/reservations/address`, barrido de completadas y aviso de privacidad nuevo en
  `svc-identity` (FR-017, FR-030)
- [x] T547 `apps/web`: dirección en el detalle, historial y aviso nuevo (FR-017, FR-030, FR-040)
- [x] T548 Cierre de la fase 6B

**Antes de probar**: copia y reconstruir.
**Vas a ver**: el aviso nuevo, la dirección exacta en tu reserva confirmada y su historial.

## Fase 7: reservar a nombre del negocio (con migración)

- [x] T549 Pruebas: administradora o miembro autorizado; sin autorización o al quitarla se rechaza y las hechas siguen;
  quien sale deja de verlas en la siguiente petición; pendiente sí, suspendido no; quien es del negocio que ofrece no, ni por
  otro; sin nombre público `PUBLIC_NAME_REQUIRED`; un pendiente puede ponerlo y un suspendido no; la dirección también a sus
  administradoras (FR-017, FR-020, FR-021, FR-031, SC-005)
- [x] T550 `miembro.puede_reservar`, su ruta en Equipo y `canBook` en mis negocios (`organizations-api.yaml`); nombre público para pendientes; `onBehalfOfCompanyId` y el filtro
  por negocio (FR-020, FR-021, FR-031)
- [x] T551 `apps/web`: autorizar en Equipo, "¿Quién reserva?", pedir el nombre público y reservas del negocio (FR-020,
  FR-031, FR-040)
- [x] T552 Cierre de la fase 7

**Antes de probar**: copia y reconstruir.
**Vas a ver**: autorizas a un miembro, reserva por el negocio; le quitas el permiso y ya no puede.

## Fase 8: reservas recibidas

- [x] T553 Pruebas: solo administradoras del que ofrece; nombre, correo y negocio, con acceso registrado y sin guardar los
  datos en reservas; el número baja al abrirla una administradora, no al listar; miembro y ajeno no ven (FR-031, FR-032,
  SC-005)
- [x] T554 Finalidad `RESERVATION_RECEIVED` en identidad, rutas `received` y `vista_en` (FR-031, FR-032). Aviso de
  privacidad nuevo: lo que ve el negocio que ofrece y que quienes administran un negocio ven quién reservó a su nombre
- [x] T555 `apps/web`: "Reservas recibidas" con la marca de nuevas (FR-032, FR-040)
- [x] T556 Cierre de la fase 8

**Vas a ver**: con la cuenta del que alquila, el número de nuevas, el nombre y correo, y el número que baja.

## Fase 9A: la suspensión con su aviso y Redis (con migración)

- [x] T557 Pruebas del aviso con PostgreSQL y Redis reales: suspensión y outbox en la misma transacción; repetido no hace
  nada; **aviso atrasado, tras reactivar, no toca las reservas hechas después**; no confirma nada desde la suspensión, ni con
  el pago en curso; las empezadas siguen; con reservas apagada o Redis caído, al volver termina en menos de 1 minuto; **un
  aviso que Redis pierde** se recupera con el repaso de 30 s, también si el negocio ya se reactivó, y no se aplica dos veces
  (FR-012, FR-025, FR-026)
- [x] T559 `redis-events` (contraseña, sin puerto, AOF, sin expulsar, volumen `eventos`, 128 MB), `ioredis` y todo lo de
  "Pieza nueva" (FR-025)
- [x] T560 Veda y outbox al suspender en organizaciones, relevo cada 2 s, consumidor en reservas con `evento_procesado`,
  repaso y `suspended` interna (FR-012, FR-025)

**Antes de probar**: copia, `pnpm install`, `pnpm secrets:dev` y reconstruir.
**Vas a ver**: suspendes un negocio con reservas y las que no empezaron quedan «Anuladas»; también si apagas reservas un
rato. El motivo en pantalla, el número antes de suspender y la devolución llegan con la 9B.

## Fase 9B: devoluciones, número y pantallas

- [x] T558 Pruebas de devoluciones y del número: una sola por cobro aunque el evento se repita, incluidas las anotadas desde
  la fase 6A; el panel recibe solo la cantidad y exige el permiso de suspender (FR-013, FR-025, SC-005)
- [x] T561 Relevo de `booking.refund-due` y devolución en finanzas (FR-013, FR-025)
- [x] T562 `apps/web`: número antes de suspender y "El negocio no está disponible" en la reserva anulada (`annulReason`
  todavía no llega en la respuesta). Lo mismo en un horario guardado que se soltó por la suspensión: hoy dice «Se acabaron
  los 15 minutos» (FR-025, FR-030, FR-040)
- [x] T563 Cierre de la fase 9, con la medición de memoria (hecha fuera de Docker; la medición en Docker queda para la
  fase 10, ver plan.md, fase 9B)

**Vas a ver**: cuántas reservas se anularán antes de suspender, el motivo en la anulada y la devolución.

## Fase 10: cierre

- [x] T564 Recorrido completo en `tests/e2e`: buscar, reservar, pagar, consultar, a nombre de un negocio y suspender; celular
  desde 320 px, axe, textos y siluetas; sin dejar ofertas visibles ni horarios ocupados en tu base (FR-040, SC-004)
- [x] T565 Prueba de lo que nunca sale: ninguna respuesta pública, ajena o registro da reservas, nombres, correos ni
  direcciones que no tocan (FR-031, SC-005)
- [x] T566 `measure-r3.mjs` con 5000 ofertas y muchas reservas: p95 bajo 2 s y memoria bajo el 85 % (SC-003)
  - Hecho sin Docker (2026-12-30): 41 670 reservas sembradas, búsqueda con fecha p95 0,16 s y CUMPLE
  - En el PC, con Docker (2026-12-30, `5e32646`): **CUMPLE**. p95: búsqueda 0,12 s, catálogo 0,22 s, pago 0,44 s. Memoria:
    catálogo 72 %, organizaciones 64 %, reservas 62 %, finanzas 45 %, Redis 14 %; 100 devoluciones de 100
- [ ] T567 `docs/database/`, `docs/security/`, guía de arranque, respaldo, lista a mano (con el tiempo de una reserva, menos
  de 3 minutos), `comprobar.ps1 -Pantalla` en tu PC y cierre de R4 (SC-001, SC-002, SC-004). Decidir el límite de
  intentos de pago rechazados por reserva (plan.md, fase 6A)
  - Hecho: límite de 10, documentos, guía, `docs/security/asvs-reservations.md` y `lista-a-mano.md`. Revisada por otra
    conversación, sin errores. En el PC (2026-12-30, `5e32646`): calidad, las 5 integraciones, imágenes y 202 recorridos bien;
    Docker Desktop se trabó una vez al crear Redis y bastó reiniciarlo
  - **Falta solo SC-004**: el tiempo de una reserva a mano. Lo mide el equipo con `docs/guion-de-pruebas.md`, que cubre R1 a R4

**Vas a ver**: `RESULTADO: TODO BIEN` y la lista para probar a mano.

## Cobertura

Cada FR y SC de la especificación tiene al menos una tarea (números sin la T).

| Requisito | Tareas |
|---|---|
| FR-001 | 501, 502, 515, 516, 517 |
| FR-002 | 508, 512, 515, 516, 520, 524 |
| FR-003 | 508, 512 |
| FR-004 | 508, 512, 513, 521 |
| FR-005 | 507, 510, 513, 516 |
| FR-006 | 507 |
| FR-007 | 502, 503, 512, 517 |
| FR-010 | 521, 524, 525, 527, 529, 540 |
| FR-011 | 520, 522, 524, 532, 533, 534 |
| FR-012 | 523, 540, 542, 557, 560 |
| FR-013 | 539, 540, 541, 542, 543, 558, 561 |
| FR-014 | 515, 521, 525 |
| FR-015 | 540, 542, 543 |
| FR-016 | 521, 522, 524 |
| FR-017 | 545, 546, 547, 549 |
| FR-020 | 521, 549, 550, 551 |
| FR-021 | 521, 523, 549, 550 |
| FR-022 | 509, 510, 513 |
| FR-023 | 509, 510, 511, 513 |
| FR-024 | 528, 529, 530, 532, 533, 534, 535, 536, 537 |
| FR-025 | 557, 558, 559, 560, 561, 562 |
| FR-026 | 540, 557 |
| FR-030 | 522, 527, 529, 530, 545, 546, 547, 562 |
| FR-031 | 527, 529, 545, 549, 550, 551, 553, 554, 565 |
| FR-032 | 553, 554, 555 |
| FR-040 | 503, 513, 517, 525, 530, 537, 543, 547, 551, 555, 562, 564 |
| SC-001 | 520, 567 |
| SC-002 | 539, 540, 567 |
| SC-003 | 518, 566 |
| SC-004 | 564, 567 |
| SC-005 | 508, 527, 545, 549, 553, 558, 565 |
