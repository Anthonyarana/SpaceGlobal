# Implementation Plan: Reservas (R4)

**Branch**: `005-reservations` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md) (aprobada, `5f1ea8a`)
**Estado**: aprobado por Anthony Arana el 2026-12-28, con las correcciones de la revisión.

## Resumen

Buscar por fecha, ver disponibilidad y precio, guardar 15 minutos, pagar (simulado) y consultar reservas. Crece
`svc-reservations` y cambian catálogo, negocios, identidad y web. Piezas nuevas: **`svc-finance`** (fase 6) y un **Redis de
eventos** (fase 9).

| Nuevo | Para qué | Memoria | Descartado |
|---|---|---|---|
| `svc-finance` (base `sg_finance`, esquema `pagos`) | La constitución da los pagos a este servicio (III) | 256 MB | Guardar el pago en `reservas`: menos memoria, pero rompe III y habría que moverlo |
| `redis-events` (con contraseña, sin puerto publicado) | Avisos entre servicios (Redis Streams). Decidido por Anthony | 128 MB (datos hasta 64 MB) | Reenviar por HTTP: sin contenedor nuevo, pero no es lo que dice la constitución |

Aplicaciones: de 1344 a **1600 MB**, más 128 MB de Redis (en la constitución va en otra máquina; en tu PC suma). Los
`*-migrate` se apagan al terminar. No hace falta Redis de caché. Librería nueva: cliente de Redis (`ioredis`).
`btree_gist` es una extensión que ya trae PostgreSQL.

## 1. Buscar por fecha: dos bases

**Decisión**: el catálogo ordena y reservas dice qué está libre, por tandas. Nadie guarda copia de lo del otro.

1. Con ciudad, el catálogo pide a `svc-organizations` los establecimientos visibles de esa ciudad (una llamada).
2. Filtra en SQL ciudad, categoría, capacidad o cantidad, precio por hora y mínimo de horas. Con fecha, **calcula el total
   en SQL** (precio, descuento y cantidad) y ordena por total e id. Sin fecha, el orden de R3.
3. Toma 100 candidatas desde el cursor. Pregunta, una vez por tanda, a organizaciones cuáles se muestran y a reservas
   cuáles están libres (horario, bloqueos, reservas, guardados, tiempo libre, anticipación, 90 días y existencias).
4. Junta 20 libres o revisa 200, como en R3, y muestra "Ver más". El cursor es total e id.

Cada recurso va con **su zona horaria**: la misma hora del reloj es otro instante en Galápagos. En lo que tiene unidades con
código, reservas responde **qué unidades están ocupadas** y el catálogo las descuenta de las que ofrece hoy. Restar solo
cantidades contaría dos veces una unidad bloqueada que luego se trasladó o se dio de baja.

Así como mucho hay 2 tandas y nunca se cargan las 5000 ofertas. El cálculo del precio es **una función** en
`packages/contracts`; una prueba compara el SQL con ella. El total se redondea una sola vez, al final.

**Se descarta**: que reservas guarde una copia de las ofertas (puede quedar vieja), y traer todo y ordenar en memoria.
**Límites**: una parte puede llegar vacía si casi todo está ocupado; la web pide sola la siguiente, hasta 5 seguidas, antes de
mostrar "Ver más". Si alguien cambia un precio entre dos
páginas, esa oferta puede saltarse. Si reservas no responde, la búsqueda con fecha dice "no disponible por un momento"; sin
fecha sigue funcionando. Mismos límites de Nginx que R3. Se mide con 5000 ofertas y muchas reservas (SC-003).

## 2. Reservas dobles (RN-001)

`reservas.asignacion_recurso`: reserva, recurso, `unidad_id`, período `tstzrange` y `activa`.

```sql
EXCLUDE USING gist (recurso_id WITH =, unidad_id WITH =, periodo WITH &&) WHERE (activa)
```

- **Con código** (equipos y mobiliario): una fila por unidad; se eligen las libres de número más bajo.
- **Sin código**: cada lugar recibe un id fijo calculado del recurso y su número. Un espacio tiene 1; un servicio o
  personal, tantos como su cantidad simultánea. La misma restricción sirve para todo. Al bajar la cantidad, lo reservado en
  un lugar que desaparece pasa a otro libre, como las unidades.
- **Tiempo libre**: el período guardado es inicio a fin **más el tiempo libre** que tenía el negocio al reservar. Vale
  también para la reserva que llega antes. Cambiar el ajuste no toca las reservas hechas.
- **Bloqueos**: un disparador en la base, con turno por recurso, rechaza una reserva sobre un bloqueo y un bloqueo sobre
  una reserva. El tiempo libre no cuenta contra bloqueos ni horario.
- **Vencidos**: la restricción no mira el reloj. Un guardado vencido se pasa a "Vencida" en la base antes de guardar otro
  encima, y además cada 30 s. Las consultas ya lo tratan como libre.
- **Por persona**: índice único (un solo guardado activo) y conteo bajo turno (10 por hora). Guardar otro horario suelta el
  anterior en la misma transacción; si no se consigue el nuevo, el anterior se conserva.
- **Orden de los turnos**: guardar, confirmar, anular, vencer, bloquear, cambiar el horario y `prepare` toman los turnos
  siempre en el mismo orden: persona, negocio, establecimiento, recurso. Los de negocio y establecimiento son compartidos al
  reservar, para que dos salas distintas no se esperen, y exclusivos en `prepare`. Así dos operaciones a la vez no se traban.

Pruebas: 50 a la vez sobre lo mismo (SC-001), existencias mayores que 1, unidades cruzadas en distinto orden, cruce de
medianoche y bloqueo contra guardado.

**Se descarta**: restricción sobre el recurso (no sirve con varias unidades), contar existencias sin restricción (falla con
dos a la vez), Redis como candado (IV lo prohíbe) y meter los bloqueos en la misma tabla (habría que repetir cada bloqueo
en hasta 1000 unidades).

## 3. Cambios que estorban a una reserva (FR-024)

**Decisión**: quien va a cambiar algo **pide permiso a reservas antes**, y reservas anota una versión.

`reservas.control(ambito_id, version, vedado_hasta)`; el ámbito es un recurso, un establecimiento o un negocio.

1. Catálogo (o negocios) llama a `changes/prepare`. Reservas toma el turno, comprueba las reservas sin terminar, sube la
   versión y **veda** nuevos guardados en ese ámbito 60 s.
2. El otro servicio guarda su cambio y llama a `changes/finish`, que sube otra vez la versión y quita la veda.
3. Al guardar o confirmar, reservas lee la versión **antes** de preguntar datos a otros servicios y la comprueba dentro de
   la transacción. Si cambió o hay veda, se repite.

El otro servicio guarda en menos de 15 s o abandona: nunca después de que venza la veda. Así dos cambios a la vez no se
cruzan. Si el otro servicio se cae a medias, la veda vence sola. Si reservas no responde, el
cambio **no se hace** (503). Los bloqueos y el horario están en la misma base: basta el turno por recurso.

| Cambio | Resultado con reservas sin terminar |
|---|---|
| Bloquear o quitar del horario esa hora | Se rechaza y se muestran |
| Baja, salida, ajuste o traslado de una unidad asignada, habiendo otra libre | **La reserva pasa sola a otra unidad**, queda en el historial y el cambio se hace |
| Lo mismo sin unidad libre, o bajar la cantidad o el aforo por debajo de lo reservado | Se rechaza y se muestran |
| Mover el recurso, archivarlo; desactivar el establecimiento o cambiar su zona | Se rechaza y se muestran |
| Pausar la oferta, cambiar precio, descuento o condiciones | Se permite; lo reservado conserva lo suyo |

**Se descarta**: preguntar "¿hay reservas?" y luego guardar (se cruzan), y que reservas sea dueña de las unidades (III).

## 4. Guardar, pagar y confirmar

Estados: `HELD` (Guardada), `EXPIRED` (Vencida), `CONFIRMED` (Confirmada), `COMPLETED` (Completada), `ANNULLED` (Anulada).
Cada cambio deja una fila en el historial; nada se borra.

- **Guardar**: reservas pide al catálogo la oferta actual (publicada, negocio verificado, establecimiento activo, precio,
  unidades) y a organizaciones si la persona puede reservar. Congela precio, desglose, comisión 10 %, cancelación,
  condiciones, tiempo libre, moneda, país y zona.
- **Pagar**: marca "pago en curso" (el barrido no la vence), pide el cobro a `svc-finance` y confirma con un cambio de
  estado condicionado, volviendo a comprobar FR-012. Cada intento lleva su propio id, creado en el navegador:
  repetir **el mismo intento** devuelve su resultado, y tras un rechazo se puede probar con otro. Finanzas admite un solo cobro aprobado por reserva, con un índice único (SC-002).
- **Respuesta perdida**: "comprobar pago" y el barrido preguntan a finanzas y terminan el trabajo.
- **Antes de soltar** un horario con un pago en curso, reservas **cierra el cobro** en finanzas: si ya estaba aprobado,
  confirma; si no, queda cerrado y un cobro que llegue tarde se rechaza. Preguntar solo "¿se cobró?" no basta: el cobro
  podría llegar un segundo después. Si finanzas no responde, el horario sigue apartado y se reintenta.
- **Cobrado y ya no se puede confirmar**: se anota la devolución (RN-013).
- La pasarela es simulada, detrás de una interfaz; permite probar aprobado y rechazado. Nunca pide tarjeta.

**Se descarta**: que la web llame a finanzas (podría confirmar sin pagar) y tener la transacción abierta esperando el cobro.

## 5. Suspensión (FR-025)

1. `svc-organizations` pide a reservas la veda del negocio (la del punto 3) y guarda **en la misma transacción** la
   suspensión y el aviso en `evento_outbox`.
2. Un relevo publica cada 2 s en Redis Streams `company.suspended.v1` (solo ids, sin datos personales).
3. Reservas lo consume una sola vez (tabla de eventos procesados), anula las que no empezaron **y se hicieron antes de la
   suspensión** (`occurredAt`; un aviso atrasado no toca las hechas después de reactivar) y pide las devoluciones por
   su propio `evento_outbox`; finanzas devuelve una sola vez por cobro.

Desde la suspensión no se confirma: confirmar pregunta si sigue verificado y comprueba la versión del negocio. Si la veda
no llega porque reservas está caída, tampoco puede confirmar nada; al volver, pregunta de nuevo. Si justo en ese instante
se colara una, el aviso la anula. Lo que falle se reintenta; recuperado el servicio, termina en menos de 1 minuto. Por si
Redis perdiera un aviso, reservas pregunta **cada 30 s** a organizaciones por los avisos de suspensión desde el último que vio
(los lee de su `evento_outbox`, con el mismo `eventId`): así el minuto se cumple también entonces, incluso si el negocio ya se
reactivó, y un aviso recibido por los dos caminos cuenta una vez.

Antes de confirmar, el panel pide a reservas **solo el número** que se anulará.

## 6. Lo demás

- **Disponibilidad de la ficha**: la sirve el catálogo (comprueba que se ve) con los datos de reservas; la cuadrícula marca
  cada media hora libre, ociosa u ocupada, con texto además de color.
- **Descuento**: un porcentaje (5–50), unos días y **una franja** (inicio y duración). Columnas en `oferta_recurso`.
- **Ajustes del negocio** (anticipación y tiempo libre): `reservas.ajuste_negocio`.
- **A nombre de un negocio**: columna nueva `puede_reservar` en `miembro`. Si el negocio no tiene nombre público, **una
  administradora lo escribe** antes de su primera reserva. Hoy el catálogo solo se lo permite a un negocio verificado: se abre
  también a los pendientes, con las mismas reglas y límites (no a los suspendidos). Se comprueba en cada petición: quien sale deja de ver al momento.
- **Dirección**: no se copia. Se pide a organizaciones solo si la reserva es tuya y está Confirmada o Completada.
- **Nombre y correo de quien reserva**: se piden a identidad al mostrar "Reservas recibidas", con registro de acceso. En
  `reservas` solo hay ids. Aviso de privacidad nuevo.
- **Completada**: el barrido la marca cuando termina. **Marca de nuevas**: `vista_en`.

## Modelo de datos (solo se agrega)

| Base | Cambio |
|---|---|
| `sg_reservations` | `reserva`, `reserva_historial`, `asignacion_recurso`, `control`, `ajuste_negocio`, `evento_outbox`, `evento_procesado` |
| `sg_finance` (nueva) | `pago`, `devolucion`, `evento_procesado` |
| `sg_catalog` | Columnas de descuento en `oferta_recurso` (vacías = sin descuento) |
| `sg_organizations` | `miembro.puede_reservar` (no, por defecto) y `evento_outbox` |
| `sg_identity` | Nueva versión del aviso de privacidad y finalidad de consulta para reservas |

Contratos: [reservations-api.yaml](./contracts/reservations-api.yaml), [catalog-api.yaml](./contracts/catalog-api.yaml),
[internal-api.yaml](./contracts/internal-api.yaml) (incluye negocios, finanzas e identidad),
[organizations-api.yaml](./contracts/organizations-api.yaml) (permiso de reservar) y
[events.yaml](./contracts/events.yaml).

## Cambios en lo que ya funciona

| Parte | Qué cambia |
|---|---|
| Catálogo | La portada gana el buscador en píldora y pierde el tablero de ejemplo; filtros nuevos; ficha con horas y precio; descuento en la oferta |
| Inventario y recursos | Los cambios del punto 3 preguntan antes a reservas; si está caída, no se guardan |
| Nombre público | Un negocio pendiente también puede ponerlo |
| Negocios | Lo mismo al desactivar un establecimiento o cambiar su zona; permiso de reservar en Equipo |
| Panel | Al suspender dice cuántas reservas se anulan |
| Horarios y bloqueos | Rechazan lo que choque con una reserva |

**Cómo se protege tu base**: solo migraciones nuevas, que agregan (ninguna aplicada se edita ni se borra nada) y dejan
funcionar la versión anterior. `pnpm db:init:finance` crea solo la base nueva. Antes de cada fase con migraciones, una copia
con `pg_dumpall` a `out/` (fuera de Git: tiene datos cifrados). Nunca `down -v`. El volumen `eventos` se suma a los
que no se borran (`compose.yaml`, README). Las pruebas pesadas usan una copia aparte: `measure-r3.mjs` se niega a correr si ve
volúmenes que no conoce, así que cada volumen o imagen nueva se agrega ahí, en `comprobar.ps1` y en CI en la misma fase.

## Fases

Cada una termina con pruebas, commit y algo que ves en `https://localhost`.

| Fase | Qué se hace | Cómo lo pruebas en tu PC |
|---|---|---|
| 1 | Buscador sin fecha: ciudad, categoría, capacidad, precio (FR-001, 007) | Buscas una sala en Quevedo desde la portada |
| 2 | Disponibilidad y precio en la ficha; descuento; anticipación y tiempo libre | Pones 20 % de 14 a 17, eliges horas y ves el total |
| 3 | Búsqueda con fecha, ordenada por total; medición con 5000 ofertas | Bloqueas una sala: deja de salir a esa hora |
| 4 | Guardar 15 minutos, restricción de exclusión, "Mis reservas" básica; choque con bloqueos y horario | Dos navegadores reservan lo mismo: entra uno |
| 5 | Permiso antes de cambiar catálogo y establecimientos (FR-024) | Con un horario guardado, intentas archivar la sala y no deja |
| 6 | `svc-finance`, pago simulado, confirmación, dirección, historial | Pagas, repites, rechazas; ves la dirección |
| 7 | Reservar a nombre del negocio | Autorizas a un miembro y reserva por el negocio |
| 8 | "Reservas recibidas" y marca de nuevas | El que alquila ve nombre y correo, y el número baja |
| 9 | Redis, outbox y anulación al suspender | Suspendes y en menos de 1 minuto quedan Anuladas; también apagando reservas un rato |
| 10 | Cierre: celular 320 px, recorrido completo, medición, lista a mano | Todo junto |

Hasta la fase 6 no hay reservas confirmadas. Antes de la fase 9, suspender un negocio todavía no anula sus reservas.

## Decidido al programar la fase 1

- El buscador va en la portada, entre la cabecera celeste y las categorías. Se busca con el botón «Buscar» o Enter, y los
  filtros quedan en la dirección (`?ciudad=EC.12.1205&personas=8&min=5&max=20`) junto a `categoria`.
- La ciudad es una sola lista con buscador («Todo Ecuador» por defecto); a la API viajan país, provincia y ciudad.
- «Personas o unidades»: aforo en un espacio; unidades no retiradas en su establecimiento en equipos y mobiliario;
  cantidad en personal y logística.
- El catálogo elige los ids de oferta con una consulta SQL (filtros, orden y cursor) y después lee las tarjetas. La ciudad
  la pregunta a organizaciones en cada consulta (`/internal/catalog/places`).
- «Cantidad de opciones» y la sección de ciudades de `docs/design/README.md` no entran: ninguna tarea las pide.
- Al revisar: si los resultados quedan debajo de la pantalla (en un celular), al buscar la página baja hasta ellos; a un lector
  de pantalla se le dice cuántas opciones hay a la vista. Una ciudad que no existe en la dirección se ignora.
- Al revisar: con 5000 mobiliarios de 100 unidades, el filtro de cantidad más costoso (sin coincidencias) tarda unos 0,1 s.

## Decidido al programar la fase 2

- La función de precio es `priceOf` (`packages/contracts/src/catalog/price.ts`): cuenta en doscientosavos de centavo, con
  enteros, y redondea una vez. En el desglose, la línea sin descuento se redondea y la de descuento es el resto del total.
- Una franja de descuento que pasa de la medianoche es del día en que empieza. «Desde» y «Hasta» iguales son 24 horas.
- La cuadrícula solo lista las medias horas de atención del día pedido y del siguiente. «Ocupada» es: bloqueada, sin
  unidades suficientes, antes de la anticipación o después de 90 días. Una hora del reloj que no existe (cambio de horario)
  no se lista.
- La cotización siempre trae el total; si no se puede, `available: false` y la primera regla que falla: mínimo, 24 horas,
  horario, anticipación o 90 días (se cuentan al comienzo), cantidad, ocupado. Más de 48 horas responde 400.
- En un espacio la cantidad son personas: no cambia el precio y no puede pasar del aforo.
- Reservas responde al catálogo las medias horas y los periodos con unidades bloqueadas; el catálogo descuenta.
- `booker` devuelve por ahora solo el papel en el negocio que ofrece y si está verificado. La fase de reservar a nombre del
  negocio le suma lo demás.
- El tiempo libre se guarda, pero no afecta todavía: solo cuenta entre reservas (fase 4A).
- En la ficha no hay un horario elegido de entrada; además de los 7 días del diseño hay «Otra fecha», hasta 90 días.
  «Reservar» sigue como antes hasta la fase 4A. Los extras y «guardamos 15 minutos» del diseño no entran.
- Al revisar: las unidades tienen que estar libres **de principio a fin**. La cuadrícula mira cada media hora por separado,
  así que un horario de horas «Libre» puede responder `TAKEN`. Las fases 3 y 4A cuentan igual.
- Al revisar: las horas del día siguiente salen mientras se elige la última hora o si el horario llega hasta ellas, y solo
  hasta 24 horas después. El total dice también el día y las horas. «Otra fecha» se puede escribir con el teclado.
- Al revisar: reservas tampoco calcula periodos de más de dos días (400).

## Decidido al programar la fase 3

- La regla de «se puede reservar» está en `apps/svc-catalog/src/public/rules.ts`; la usan la cotización y la búsqueda.
- Buscar con fecha pide `from` y `to` juntos, en medias horas y hasta 24 horas; si no, 400. Sin ellos, la búsqueda es la
  de antes y no llama a reservas. Una fecha pasada o fuera de la anticipación o de los 90 días no encuentra nada.
- Sin «Personas o unidades» se busca 1. En un espacio la cantidad son personas y no cambia el total.
- El total se calcula en SQL, en centavos, con la misma cuenta que `priceOf`; las ofertas que piden más horas mínimas se
  descartan ahí. Orden y cursor por (total, id); un cursor de la búsqueda sin fecha en una con fecha (o al revés) da 400.
- Tandas de 100, hasta 200 revisadas: una llamada a negocios y una a reservas por tanda. Si reservas no responde, 503.
- La web junta solas hasta 5 partes vacías seguidas antes de mostrar «Ver más». Ante el 503 ofrece «Quitar la fecha».
- La fecha mínima del campo es la de Galápagos (el lugar más atrasado). «Desde» y «Hasta» son listas de medias horas.
- Desde un resultado, la ficha abre con la fecha, las horas y la cantidad buscadas.
- Medición sin Docker (nube, 16 núcleos, 5025 ofertas, 1 de cada 3 con descuento y 1 de cada 6 copias bloqueada):
  búsqueda con fecha 144 ms y cuadrícula 68 ms en p95. La memoria se mide en el PC.
- Al revisar: el descuento se cuenta en SQL por lo que se cruzan el periodo y la franja de cada día, no media hora a media
  hora. Con 5000 ofertas con descuento, buscar 24 horas pasó de 0,65 s a 0,2 s, con los mismos totales.
- Al revisar: una fecha a medio escribir se avisa en vez de ignorarse; «Ver más» que no trae nada lo dice y recibe el foco;
  las horas con decimales van con coma; «Libres el…» no sale cuando no hay nada.

## Decidido al programar la fase 4A

- La regla de «se puede reservar» pasó a `packages/contracts/src/reservations/rules.ts`; la usan la cuadrícula, la
  cotización, la búsqueda (catálogo) y el guardado (reservas). No hay otra copia.
- Los lugares de lo que no tiene código salen del id del recurso y su número (`placeIds`). Catálogo y reservas usan los mismos.
- Reservas descuenta lo guardado dentro de `availability`: cada reserva sin vencer ocupa desde su inicio menos el tiempo
  libre actual hasta su fin más el que tenía al reservar. Los bloqueos no llevan tiempo libre.
- `POST /bookings` pregunta al catálogo y a organizaciones **antes** de abrir la transacción. Dentro toma los turnos,
  vuelve a calcular y guarda. Si en `control` hubo un cambio mientras preguntaba, repite (3 veces; después, 503). Se
  compara la hora `cambiado_en`, no el número de versión; `prepare` y `finish` llegan en la fase 5.
- `expectedTotal` es obligatorio. Repetir el id con los mismos datos devuelve la misma reserva; con otros,
  `BOOKING_MISMATCH`; si es de otra persona, 404.
- La respuesta trae `expiresInSeconds`, para que la cuenta no dependa del reloj del aparato.
- La base impide el cruce con `EXCLUDE` sobre `asignacion_recurso` y con disparadores contra los bloqueos.
- Bloquear lo reservado responde `BOOKED` sin la lista; la lista y el rechazo al cambiar el horario son de la fase 4B.
- Pendiente hasta su fase: recargar la página pierde el aviso de lo guardado (4B, "Mis reservas"); bajar la cantidad o
  quitar unidades con reservas todavía no se comprueba (5).
- En la ficha de un espacio para más de una persona se puede indicar «Personas».
- Al revisar: el cruce se mira por recurso **y** unidad (`20270124000200_cruce_por_recurso`). Los lugares salen del id del
  recurso, que crea el navegador: mirando solo la unidad, un recurso con un id casi igual podía ocupar lo de otro negocio.
- Al revisar: «Volver a la oferta» no pierde lo guardado; la ficha dice que es suyo y deja verlo. El rechazo desaparece al
  elegir otra hora. Al pedir entrar viaja lo elegido, no lo buscado antes. Bloquear lo reservado lo dice en la pantalla.

## Decidido al programar la fase 4B

- Un guardado por persona lo impide el índice único parcial `reserva_un_guardado`. Al guardar, además, se toma el turno de la
  persona antes que los del negocio, el establecimiento y los recursos (el anterior y el nuevo, en orden de id).
- El guardado anterior queda «Vencida», con `vence_en` en ese momento, dentro de la misma transacción que crea el nuevo. Si
  el nuevo no se consigue, no cambia nada y conserva su tiempo.
- La migración `20270125000100_un_guardado` deja guardado el más reciente sin vencer de cada persona y pasa los demás a
  «Vencida», con su historial. No borra nada.
- Pedir otra vez la misma oferta, horas y cantidad devuelve el guardado que ya tiene: no reinicia los 15 minutos ni cuenta
  para el límite.
- El límite son 10 horarios guardados en la última hora, según el reloj de PostgreSQL. Los pedidos rechazados no cuentan.
- Se sumó `GET /bookings/current` para que la ficha sepa cuál es su guardado también al recargar o en otro navegador.
- En la ficha, las horas que ocupa su propio guardado salen «Tu horario» y se pueden elegir. El total y la cuadrícula son
  públicos y lo siguen contando como ocupado; la última palabra la tiene `POST /bookings`.
- El historial muestra estado y fecha. El «quién» llega en la 6B (T545).
- `BOOKED` trae en `current` hasta 50 reservas (id, inicio y fin en hora del lugar, cantidad) y el total. Sin datos de
  quien reservó: eso es de la fase 8.
- Al cambiar el horario semanal solo estorba lo que hoy está abierto y dejaría de estarlo, desde la media hora en curso.
- Al revisar: pedir otra vez lo mismo devuelve el guardado que ya tiene solo si el total no cambió; si cambió, se guarda
  con el que acaba de ver.
- Al revisar: una reserva que ya terminó no impide bloquear, tampoco en la base (`20270125000200_bloqueo_terminadas`).
- Al revisar: al cargar la ficha, el aviso de lo guardado no toma el foco; sí al volver de verlo. El de otra oferta se quita
  al vencer. En «Mis reservas» cada una cuenta el tiempo desde que llegó, y «Ver más» lleva el foco a la primera nueva.

## Decidido al programar la fase 5

- Las rutas internas son `changes/version`, `changes/prepare` y `changes/finish`. Solo las aceptan el token del catálogo
  (recursos) y el de organizaciones (establecimientos). El ámbito «negocio» y `SUSPEND` llegan en la fase 9 (T560).
- Un solo cambio a la vez por recurso o establecimiento. Mientras dura, otro recibe `CHANGE_BUSY`. Quien pide vuelve a
  leer y a pedir durante 5 s; si no lo logra, 503 `CHANGE_UNCHECKED` con `Retry-After: 5`.
- Para quitar unidades o bajar la cantidad de un servicio, el catálogo lee primero la versión (`changes/version`) y la
  manda en `seenVersion`: nada se decide con datos leídos antes de otro cambio.
- La veda dura 60 s. El otro servicio comprueba, justo antes de confirmar su transacción, que no hayan pasado 15 s desde
  que pidió; si pasaron, no guarda. `finish` se puede repetir y solo quita la veda de su `changeId` (columna
  `control.cambio_id`, migración `20270126000100_permiso_cambios`). Si no llega, la veda vence sola.
- Guardar un horario de una oferta se repite si hubo veda en cualquier momento desde que empezó.
- La reserva pasa a una unidad que esté libre todo su período, contando el tiempo libre, y sin bloqueo. Si una no cabe
  en ningún lado, no se mueve ninguna. La asignación anterior queda inactiva y el historial suma `REASSIGNED` (la
  persona ve «Pasó a otra unidad por un cambio del negocio»).
- El catálogo no pide permiso cuando no puede estorbar: entradas, traer de vuelta, quitar unidades que no se ofrecen,
  repetir un movimiento, ni cambiar nombre, precio u oferta. Organizaciones solo lo pide al desactivar o cambiar la zona.
- Al revisar: con cientos de unidades y miles de reservas, buscar a dónde pasarlas dejaba el servicio parado más de un
  minuto. Ahora se acomodan una tras otra mirando solo lo de cada unidad, y se guardan de una vez: 6000 en 2,3 s. Solo si
  alguna se queda fuera, y son hasta 500, se prueban otras combinaciones.
- Al revisar: reservas se da 6 s para dar el permiso (`CHANGE_PREPARE_MS`) y quien pide espera 9 s: si no lo logra, allí se
  deshace y aquí se sabe.

## Decidido al programar la fase 6A

- Finanzas tiene una sola tabla, `pagos.pago` (reserva e intento; aprobado, rechazado o cerrado). Un índice único parcial
  deja por reserva un solo resultado que no sea rechazo: un cobro aprobado o un cierre. La aplicación solo lee e inserta.
  Las tablas de devoluciones y eventos se crean en la fase 9.
- Hay como mucho un intento sin resolver por reserva. «Pago en curso» es `pago_desde` con valor: sigue Guardada, no vence
  ni se suelta. Otro intento, o guardar otro horario, recibe `PAYMENT_IN_PROGRESS`.
- Reservas espera a finanzas 3 s. Pasados 10 s sin respuesta, el intento se resuelve: si el guardado ya venció, se cierra
  el cobro (aprobado: confirma; cerrado: vence); si no, se repite el mismo intento pidiendo rechazo, y finanzas devuelve lo
  que de verdad decidió o deja rechazado para que una copia tardía no cobre. Antes de eso solo se consulta.
- «Comprobar pago» es el detalle de la reserva. El barrido resuelve lo pendiente en orden al azar, hasta 20 s por pasada.
- Que la oferta, el negocio y el establecimiento sigan activos lo dice el catálogo (la oferta se puede reservar), antes de
  cobrar y otra vez al confirmar. No se usa organizaciones: a quien no es miembro no le dice el estado del negocio.
- Confirmar: se pregunta al catálogo fuera de la transacción; dentro, con los turnos del plan, se comprueba que no haya
  habido veda ni cambios desde que se preguntó (si no, se repite hasta 3 veces y lo termina el barrido). Si ya no se puede:
  vence o queda como está y se anota `booking.refund-due` en la misma transacción.
- El monto y la moneda los pone reservas con lo guardado. El navegador solo manda el intento, la aceptación y, por ser
  simulado, aprobar o rechazar.
- «Completada» llegó en la 6B.
- Al revisar: si se sabe del cobro cuando la reserva ya empezó, no se confirma. Vence y queda anotada la devolución
  (`NOT_CONFIRMABLE`): a la persona nadie le dijo que la tenía.
- Al revisar: si los 15 minutos se acaban mientras se envía el pago, la página espera la respuesta en vez de decir que
  venció. «Sigue guardado» se quita al vencer, y «no pudimos saber» al confirmarse.
- Para el cierre: los pagos rechazados de una reserva no tienen límite de intentos. Con el pago simulado no urge.

## Decidido al programar la fase 6B

- La dirección exacta solo va en el detalle, con la reserva Confirmada o Completada y a quien reservó. Reservas la pide
  cada vez a organizaciones y no la guarda; listas, historial y eventos no la llevan.
- Organizaciones comprueba que el establecimiento sea de ese negocio (si no, 404), anota `DIRECCION_CONSULTADA` con la
  reserva y devuelve dirección, ciudad y división. Si no responde, el detalle sale igual, con `addressUnavailable`.
- El historial dice quién: la persona, el negocio (cambió la reserva de unidad) o automático. No se guarda el id de quien
  cambió en el negocio: eso ya queda en la actividad del catálogo y de organizaciones. Los pasos de antes se rellenan en
  la migración.
- Una confirmada que terminó se lee Completada al instante; el barrido la cambia y anota el paso con la hora del fin,
  una sola vez.
- El aviso de privacidad sube una versión con «Cuando reservas». La finalidad de consultar nombre y correo de quien
  reservó llega en la fase 8.
- Al revisar: soltar un horario al elegir otro se lee «Soltada al elegir otro horario» en el historial; «Vencida» queda para
  la que venció por tiempo. Reintentar la dirección dice que está trabajando y deja el foco en su apartado.

## Decidido al programar la fase 7

- Quien administra siempre puede reservar por su negocio; a un miembro se le autoriza en Equipo
  (`miembro.puede_reservar`, migración `20270130000100_permiso_reservar`). Cambiar el papel lo vuelve a `false`. Queda en la
  actividad (`PERMISO_RESERVAR`) solo si cambió.
- Sin el permiso, o con el negocio suspendido, lo guardado sin pagar ya no se puede pagar (403) y se suelta al vencer. Lo
  confirmado sigue, y un pago ya enviado termina. A quien salió del negocio se le responde 404.
- Un miembro ve las reservas del negocio que él hizo, mientras siga en el negocio; quien administra, todas, con el nombre
  de quien reservó y la dirección si está confirmada. Solo quien la guardó puede pagarla, y la de otra persona no cuenta
  como «mi horario guardado».
- Si organizaciones no responde, «Mis reservas» muestra solo lo personal (el filtro por negocio da error). Si catálogo o
  identidad no responden, la lista sale sin nombres. No se guarda ningún nombre: solo ids.
- Los nombres de personas se piden a identidad con el propósito propio `COMPANY_BOOKINGS`; el aviso de privacidad no
  cambia.
- El nombre público ya lo puede poner quien administra un negocio pendiente; suspendido, no. El logo sigue pidiendo
  verificado.
- El mismo id de pedido con otro «a nombre de» es `BOOKING_MISMATCH`; guardar la misma hora para otro solicitante crea un
  guardado nuevo.
- Al revisar: si la persona pierde el permiso con el negocio ya elegido, se envía igual ese negocio y el servidor lo
  rechaza. Solo después del aviso la siguiente reserva es a su nombre: nunca se cambia de quién es en silencio.
- Al revisar: cuando «Mis reservas» sale sin las del negocio, la respuesta lleva `businessUnavailable` y la página lo dice
  con «Reintentar». Si no se pueden cargar los negocios al reservar, se avisa que será a nombre propio.
- Para la fase 8: el aviso de privacidad debe decir también que quienes administran un negocio ven quién reservó a su
  nombre. Va en la misma versión nueva que la fase 8 necesita, no en otra.

## Decidido al programar la fase 8

- «Recibida» es solo lo que llegó a confirmarse, aunque después se anule o se complete. Un horario guardado sin pagar no le
  muestra a nadie el nombre ni el correo.
- Quien administra las ve aunque su negocio esté pendiente o suspendido: lo confirmado sigue en pie. Un miembro recibe 403
  y quien no es del negocio, 404.
- La lista va de la más reciente a la más antigua según cuándo se reservó, 20 por parte; el cursor es el id de la última y
  tiene que ser de ese negocio.
- Listar no marca nada. Abrir el detalle pone `reserva.vista_en` una vez, para todas las administradoras.
- La respuesta lleva lo justo: sin ids de personas ni el del negocio por el que se reservó (solo `forBusiness` y su nombre
  público).
- El nombre y el correo se piden cada vez a identidad con el propósito `RESERVATION_RECEIVED` (historial:
  `RESERVAS_RECIBIDAS`) y no se guardan. Cada servicio solo puede pedir los propósitos y campos que le tocan.
- Sin identidad, la lista sale sin nombres y el detalle responde 503 sin marcarla como vista. Sin organizaciones, 503. Sin
  catálogo falta el nombre del negocio, no que fue a nombre de un negocio.
- El aviso de privacidad pasa a la versión 0.6 (migración `20270131000100_privacidad_recibidas`): «Quién ve tus reservas»
  dice lo que ve el negocio que ofrece y que quienes administran un negocio ven quién reservó a su nombre.
- Al revisar: al negocio se le habla de quien reservó («se le devuelve todo»), no de «te devuelven». La cantidad se lee
  «Personas o unidades», aquí y en «Mis reservas».
- Mejora anotada, fuera de R4: decirle al negocio qué unidad exacta le reservaron y en qué establecimiento.

## Decidido al programar la fase 9A

La 9A es la suspensión con su aviso y Redis (T557, T559, T560). La 9B (T558, T561 a T563): devoluciones, número antes de
suspender, motivo en pantalla y medición.

**Organizaciones**
- La veda (`prepare` con `{ companyId }` y `SUSPEND`) solo se pide al suspender, no al reactivar, y **nunca frena la
  suspensión**: si reservas no responde, se suspende igual.
- La suspensión y el aviso (`organizacion.evento_outbox`, migración `20270201000100_avisos_de_suspension`) se guardan juntos.
  Un turno de la base hace que `ocurrido_en` siga el orden en que se confirman, para que el repaso no se salte ninguno.
- El relevo publica cada 2 s en `spaceglobal.organizations` y anota `enviado_en` **después**: un aviso puede salir
  repetido, nunca perderse. El Stream se recorta a unos 10 000.
- `POST /organizations/internal/reservations/suspended`: con un `afterEventId` desconocido responde desde el principio.
- Los negocios suspendidos **antes** de esta fase no generan aviso.

**Reservas**
- `reservas.evento_procesado` (migración `20270201000100_suspension`) se escribe en la misma transacción que las
  anulaciones, con el turno del negocio para él solo: guardar y confirmar lo toman compartido.
- Se anulan las confirmadas (o ya completadas, si el aviso tardó) que **no habían empezado al suspender** y se hicieron
  antes. Cada una deja `booking.refund-due` con `BUSINESS_UNAVAILABLE` en `evento_outbox`; **se entrega en la 9B**.
- Lo guardado sin pagar vence. Lo que se está pagando se deja: no se confirma, vence y, si hubo cobro, queda la
  devolución. Tampoco se puede pagar después lo guardado antes, aunque el negocio se haya reactivado.
- Antes de confirmar se hace el repaso: un aviso que aún no llegó también cuenta. Si organizaciones no responde, el pago
  sigue en curso.
- El grupo del Stream se crea desde el principio (`0`) y se vuelve a crear si Redis lo perdió. Un mensaje que no se
  entiende se descarta y se registra; uno que no se pudo aplicar queda pendiente y se repite.
- El repaso corre al arrancar y cada 30 s. El último visto está en memoria: al arrancar se repasa todo.

**Redis**
- `redis:8.12.2-trixie`, usuario `redis`, sin puerto publicado, `--maxmemory 64mb` dentro de 128 MB, AOF en `eventos`, sin
  copias por intervalo. La contraseña (`.secrets/redis-events-password`) no va en los argumentos del proceso.
- Los servicios no esperan a que Redis esté sano para arrancar. La hora de la suspensión la pone la base de organizaciones
  y la de la reserva la de reservas: hoy son el mismo servidor de PostgreSQL.
- Al revisar: sin Redis todo sigue atendiendo, así que `comprobar.ps1` no notaba si no arrancaba. Ahora
  `scripts/check-containers.mjs` revisa que cada contenedor esté sano y que las migraciones hayan terminado bien.
- Al revisar, medido fuera de Docker: 20 000 reservas de un negocio se anulan en 5 s; sin Redis, por el repaso, en menos de
  30 s; con 12 personas pagando justo al suspender, ningún cobro queda sin reserva o sin devolución.
- Para la 9B: a quien tenía un horario guardado y el negocio fue suspendido, la página le dice «Se acabaron los 15 minutos»
  (también si estaba pagando), y no es cierto. Debe decir que el negocio no está disponible.

## Decidido al programar la fase 9B

**Entrega de las devoluciones**
- Reservas publica cada `booking.refund-due` pendiente en `spaceglobal.reservations` cada 2 s y anota `enviado_en`
  **después**. Finanzas (grupo `svc-finance`) lo procesa, lo confirma y lo **borra** del Stream; no se recorta por tamaño.
- Red de seguridad: cada 30 s reservas pide por HTTP interno (`POST /finance/internal/refunds`, el token que ya existía) las
  que llevan más de 20 s sin confirmar y anota `confirmado_en` (migración `20270202000100_entrega_devoluciones`). Así llegan
  también sin Redis o si Redis las pierde, incluidas las anotadas desde la 6A.
- Finanzas guarda una devolución por reserva (`pagos.devolucion`, migración `20270202000100_devoluciones`), por el total del
  cobro aprobado. Sin cobro aprobado no devuelve nada: lo anota en el registro y reservas lo vuelve a preguntar.
- No hay claves, bases ni servicios nuevos. `svc-finance` usa además Redis (`ioredis` y la contraseña que ya existía).

**Motivo en la reserva**
- Anulada: siempre `BUSINESS_UNAVAILABLE` (la suspensión es lo único que anula).
- Guardado que venció: se deduce, sin columna nueva, cuando hay un aviso de suspensión posterior a la reserva y anterior a su
  vencimiento. Lo que venció por tiempo o soltó la persona no lo lleva.
- Si al pagar el negocio ya no se puede reservar, se hace el repaso antes de soltar, para saber si fue la suspensión.
- El detalle suma `refund: { amount }` cuando hay devolución anotada.

**Pantallas**
- Antes de decir «Se acabaron los 15 minutos», la página vuelve a preguntar al servidor. Si no puede preguntar (sin
  conexión o con error), dice el texto de siempre.
- El número se pide al abrir «Suspender» y no se guarda. Si no se puede saber, se avisa y se puede suspender igual.
  Cuenta las confirmadas que aún no empiezan; lo guardado sin pagar no entra en el número.

**Al revisar**
- «Reservar» no se puede tocar mientras se calcula el total: antes ese toque no hacía nada ni avisaba (venía de la 4A). Si el
  total falla, tocarlo lo vuelve a pedir; sin verlo no se guarda.
- Si el horario se pagó, o se está pagando, en otra pestaña, la ficha lo dice al acabarse el tiempo, en vez de «Se acabaron
  los 15 minutos».
- Una reserva vencida con cobro muestra cuánto se devuelve, también al volver otro día.

**Memoria (T563), medida fuera de Docker** con el tope de memoria de Node de cada Dockerfile, 500 ofertas, carga de 30 s y
100 devoluciones (todas hechas, en menos de 5 s). Pico del proceso: finanzas 178 MiB y reservas 233 MiB, de 256. Fuera de
Docker la cifra incluye bibliotecas compartidas (sin ellas: 120 y 135 MiB), así que **no es comparable con el límite**:
`node scripts/measure-r3.mjs` (ya incluye las devoluciones) se corre en la PC en la fase 10 y ahí se juzga el 85 %.

## Decidido al programar la fase 10

- **Límite de pagos rechazados: 10 por guardado** (decidido por Anthony). El décimo ya responde `PAYMENT_LIMIT`; después
  no se llama a finanzas, ni para aprobar. El horario sigue apartado hasta vencer y la página lo explica. Guardar otra vez
  empieza de cero, con el tope de 10 guardados por hora.
- **Quién cuenta**: finanzas responde cuántos rechazados lleva la reserva (repetir un intento no suma) y reservas lo anota
  en `reserva.pagos_rechazados` (`20270203000100_limite_de_rechazos`).
- **Recorrido** (T564): es el mismo `r3-journey.spec.ts`, ahora con siluetas en «Mis reservas» y la suspensión con su
  aviso: lo confirmado se anula y hay una sola devolución. La limpieza es `scripts/clean-journey.mjs`, directo en la base:
  la llama cada recorrido y Playwright antes y después de la corrida.
- **Medición** (T566): las reservas sembradas quedan a nombre de los 10 negocios que no se suspenden al final, para que
  la devolución siga siendo la de los 100 cobros.

## Memoria

`svc-reservations` y `svc-finance`: 256 MB. `svc-catalog`: 384 MB. `redis-events`: 128 MB, sin expulsar datos y guardando
en disco (AOF, volumen `eventos`). Se mide en las fases 3, 6, 9 y 10; si un pico pasa del 85 %, se anota y se decide.

## Revisión de la constitución

| Principio | Cómo se cumple |
|---|---|
| I y II | Spec aprobada; nada se programa sin `tasks.md`; fases de punta a punta |
| III | Base y credenciales por servicio; pagos en `svc-finance`; entre servicios, API y eventos |
| IV | Exclusión en `asignacion_recurso`; vencidos por cambio de estado; Redis solo lleva avisos y no expulsa |
| V y VII | Permisos en el servidor, Zod, OpenAPI, `evento_outbox`, eventos con versión y consumo repetible |
| VI | Pruebas de concurrencia y repetición en reservas y pagos, con PostgreSQL y Redis reales |
| VIII | `numeric` con moneda, `timestamptz`, país y zona guardados |
| IX | Solo ids en reservas y eventos; acceso a datos ajenos registrado; texto aceptado con fecha; datos inventados |

Pendiente de ASVS nivel 2, como en R3: tokens internos fijos y sin TLS dentro de la red de Docker (ahora también Redis);
se resuelve antes de repartir servicios entre máquinas.

## Decidido por Anthony (2026-12-28)

1. Se monta Redis en R4 para los avisos.
2. Si se da de baja una unidad apartada y hay otra libre, la reserva cambia de unidad.
3. El descuento vale en unos días y una sola franja.
4. Un negocio sin nombre público lo escribe antes de su primera reserva.
5. Los pagos van en un servicio propio, `svc-finance`, desde R4.
