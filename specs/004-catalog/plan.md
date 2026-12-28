# Implementation Plan: Catálogo (R3)

**Branch**: `004-catalog` | **Date**: 2026-12-27 | **Spec**: [spec.md](./spec.md) (aprobada, `a8fa1ca`)
**Estado**: Aprobado por Anthony Arana el 2026-12-27, con las correcciones de la revisión.

## Resumen

Dos servicios nuevos: `svc-catalog` (esquema `catalogo`) y `svc-reservations` (esquema `reservas`, por ahora solo horarios
y bloqueos). Pantallas nuevas en `apps/web`. Volumen `fotos`. Sin Redis, eventos ni outbox. Dependencia nueva: `sharp`,
para las imágenes.

## Servicios: se crean los dos ahora (recomendado)

| Opción | A favor | En contra |
|---|---|---|
| **Crear `svc-reservations` ahora** | Cumple `ROADMAP.md`; en R4 los horarios ya están donde van las reservas | Un contenedor y una base más desde R3 |
| Guardar horarios en el catálogo y moverlos en R4 | Menos trabajo ahora | En R4 hay que mover datos entre dos bases y rehacer pantallas y pruebas |

Las reservas dobles se impiden en la base de `reservas` (principio IV), junto a horarios y bloqueos. `svc-reservations`
se crea en su propia fase (6), no al principio.

| Servicio | Pregunta a | Para qué |
|---|---|---|
| catalog | identity | Sesión, permisos y nombres para el historial |
| catalog | organizations | Rol, verificación y establecimientos |
| catalog | reservations | Horario, al publicar y en la página de la oferta |
| reservations | identity | Sesión |
| reservations | catalog | De quién es el recurso, su zona, sus unidades y su mínimo de horas |

Las preguntas van por el puerto interno 3001, solo en la red de Docker, con un token distinto por cada par. Identidad
deja a catalog usar solo la sesión y los nombres, y a reservations solo la sesión. Contratos:
[internal-api.yaml](./contracts/internal-api.yaml).

## Negocio verificado (SC-005)

El catálogo **no guarda** si un negocio está verificado: lo pregunta en cada consulta.

1. Trae las siguientes 40 ofertas publicadas, de la más reciente a la más antigua, desde donde quedó la persona.
2. Envía sus pares negocio y establecimiento a `svc-organizations` (máximo 100 por llamada).
3. Recibe cuáles se pueden mostrar, con su país, división, ciudad y zona horaria actuales.
4. Repite hasta juntar 20 visibles o revisar 200, y entrega un cursor. Al juntar 20, apunta a la última que se mostró; al
   llegar a 200, a la última revisada: así no se salta ni se repite ninguna. La web muestra "Ver más" mientras haya cursor,
   aunque la parte traiga menos de 20.

El costo es el mismo con mil ofertas o con un millón: nunca se revisa todo lo publicado. Por eso no hay total ni número de
páginas. El orden y el cursor usan fecha de publicación e id, con un índice solo de lo publicado.

Así una suspensión, un cambio de RUC o un establecimiento desactivado rigen en la consulta siguiente, sin avisos que se
puedan perder. Lo mismo para cada foto pública que el navegador pida. Varias fotos pedidas a la vez del mismo negocio
comparten la llamada en curso; no se guarda el resultado.

**Si `svc-organizations` no responde en 2 segundos**, el catálogo público responde "no disponible por un momento" (503) y
la web ofrece reintentar. Se prefiere no mostrar nada a mostrar un negocio suspendido. El panel del negocio tampoco deja
cambiar nada. Si no responde `svc-reservations`, la oferta se ve sin horario, con un aviso, y no se puede publicar.

Cuando existan eventos (Redis), se podrá guardar una copia; hoy no hace falta.

## Fotos

- **Volumen `fotos`**, aparte de `documentos`. Sin cifrar: es contenido para publicar. Un borrador solo lo ve su negocio,
  porque cada foto se entrega después de comprobar el permiso.
- **En el navegador**: si pesa más de 5 MB o mide más de 2560 px de lado, se reduce antes de subir. La vista previa se
  dibuja en un `canvas`, sin cambiar la política de seguridad.
- **En el servidor**: comprueba el tipo por sus bytes, rechaza más de 25 megapíxeles (una PNG entrelazada o una JPG
  progresiva, más de 2560 × 2560: se abren enteras en memoria), gira según la cámara, pasa a sRGB y
  **vuelve a crear** la imagen en WebP, sin ningún dato oculto. El original no se guarda.
- Poner o quitar el logo lleva la versión que se abrió (`?version=`). Quien no es del negocio, también el personal interno,
  recibe 404. Las iniciales se saltan "de", "del", "la" y similares.
- El nombre y el logo comparten la versión del perfil. Si al guardar uno solo cambió el otro, la web lo repite sobre la
  versión actual: no es un choque.
- **Dos tamaños**: lista (480 px) y página (1600 px). El logo: 96 y 256 px.
- Se escribe en un temporal y se renombra; una limpieza diaria borra archivos sin registro.
- Se entregan **por trozos** desde el disco (ADR 0010), con `ETag` y `Cache-Control: private, max-age=300`. La oferta se
  oculta en la consulta siguiente; una foto ya vista puede quedar hasta 5 minutos en ese navegador, y en ningún otro.
- El volumen `fotos` se suma a la guía de respaldo (T079 de R1), junto a `documentos`.

## Memoria

| Límite | Valor |
|---|---|
| Fotos que se procesan a la vez | **1**. Hasta 4 esperan; la siguiente recibe 503 con `Retry-After` |
| El turno se toma antes de leer el cuerpo | Ninguna foto en espera ocupa memoria |
| `sharp` | `concurrency(1)`, `cache(false)`, `MALLOC_ARENA_MAX=2`, `MALLOC_MMAP_THRESHOLD_=131072` |
| Node | `--max-old-space-size=96`, `--max-semi-space-size=8` (ADR 0011) |
| Subidas en Nginx | Comparten el cupo de los documentos: 6 en total y 3 por dirección |

| Contenedor (máquina de 4 GB) | Límite |
|---|---|
| svc-identity | 384 MB |
| svc-organizations | 256 MB |
| **svc-catalog** | **384 MB** |
| **svc-reservations** | **256 MB** |
| gateway | 64 MB |
| Total | 1344 MB |

`svc-catalog` pasa de 256 MB porque una foto abierta de 25 megapíxeles ocupa unos 75 MB además del servicio
(constitución, "Restricciones técnicas"). Se mide en la fase 2 y al final; el pico debe quedar bajo el 85 %.

## Catálogo público

- Sin sesión. Límite por dirección en Nginx (`limit_req`), sin escribir en la base: consultas 30 por segundo con ráfaga
  de 100; fotos 100 por segundo con ráfaga de 600. Pasado el límite, 429. Son altos porque una universidad o una empresa
  entera sale con una sola dirección, y una parte del catálogo pide hasta 40 imágenes.
- Las respuestas se arman **campo por campo** con un esquema estricto; lo que no está en la lista no sale.
- Sale: id de la oferta y de las fotos, título, descripción, condiciones, clase, categoría, datos del espacio, cantidad,
  precio, moneda, mínimo, cancelación, país, división, ciudad, zona, horario, nombre público y logo.
- **Nunca sale**: dirección, nombre del establecimiento, razón social, RUC, ids de personas, de negocios o de
  establecimientos, códigos de unidades ni motivos de bloqueos.
- Una prueba siembra un negocio con valores reconocibles y falla si alguno aparece en cualquier respuesta (SC-004).

## Horarios y medianoche (FR-012)

- Un tramo semanal es **día, hora de inicio y duración** (de 30 min a 24 h, de 30 en 30). "Sábado 18:00, 8 horas" termina
  el domingo a las 02:00; la pantalla lo dice. Uno del domingo por la noche sigue el lunes.
- Se guarda como hora de reloj del lugar, sin convertir. La zona es la del establecimiento: `America/Guayaquil` o
  `Pacific/Galapagos` (una hora menos). La web muestra siempre la del lugar, no la del teléfono.
- Los tramos que se cruzan se unen; si pasan de 24 h se parten en tramos seguidos. Para saber si cabe el mínimo de horas
  se juntan los seguidos, en una semana circular. Siete tramos de 24 h son "abierto siempre".
- Un bloqueo tiene inicio y fin con fecha, se escribe en hora del lugar y se guarda en UTC.
- En una oferta publicada no se puede guardar ni un horario ni un mínimo de horas que dejen de caber: antes hay que
  pausarla. Son dos bases, así que dos cambios en el mismo instante podrían cruzarse; R4 lo vuelve a comprobar al cotizar.
- Pruebas: cruce de medianoche, domingo a lunes, Galápagos con el teléfono en otra zona, y 24 horas todos los días.

## Modelo de datos

**`catalogo`** (base `sg_catalog`; nombres del documento de arquitectura)

| Tabla | Contenido |
|---|---|
| `categoria_recurso` | Lista fija, cargada por migración: código, nombre, clase |
| `recurso` | Negocio, establecimiento, clase, categoría, nombre, descripción, cantidad simultánea (servicio y personal), país, zona, `version` |
| `espacio_detalle` | Tipo, aforo, área, piso |
| `caracteristica_recurso` | Clave y valor |
| `foto_recurso` | Orden, texto alternativo, tamaños |
| `oferta_recurso` | Una por recurso: título, condiciones, precio `numeric` y moneda, mínimo de horas, cancelación, estado, `version` |
| `unidad_inventario` | Código único por negocio, estado, establecimiento |
| `movimiento_inventario` | **Solo inserción**: tipo, unidad, motivo de una lista, quién y cuándo |
| `nota_movimiento` | **Nueva**: nota opcional, aparte para poder quitarla si trae datos de una persona |
| `perfil_publico` | **Nueva**: nombre público y logo de cada negocio |
| `nombre_publico_historial` | **Nueva**, solo inserción (FR-035) |
| `registro_cambio` | **Nueva**, solo inserción: publicar, pausar, precios y cambios de logo (FR-042) |

El perfil público va en el catálogo, no en `svc-organizations`: así las fotos se procesan en un solo servicio.

**`reservas`** (base `sg_reservations`): `horario_semanal` (recurso, día, inicio, duración), `bloqueo` (recurso, inicio,
fin, tipo, quién) y `bloqueo_unidad`.

- El servicio solo puede insertar en las tablas de historial. Nada se borra: se archiva (FR-006); los tramos del horario sí
  se reemplazan.
- Los movimientos bloquean la fila del recurso, así dos a la vez no dejan existencias negativas; cada uno lleva un id del
  navegador y repetirlo no duplica. Registrar 1000 unidades es una sola transacción.
- **Traslado**: la unidad cambia de establecimiento. La oferta cuenta solo las unidades que están en el establecimiento
  del recurso, y el panel avisa: "10 están en otro local y no se ofrecen". Mover el recurso entero mueve sus unidades.
- **Sin unidades que ofrecer** (por baja, salida o traslado), la oferta publicada se pausa en la misma transacción y se le
  dice a quien hizo el movimiento. No se vuelve a publicar sola.
- **Motivo de un movimiento**: compra, devolución, daño, pérdida, desuso, traslado, corrección de conteo u otro. La nota
  avisa que no lleva nombres ni datos de personas.
- **Lugar**: siempre `country`, `division` y `city`, en códigos, como en R2. Los nombres los pone la web.

## Contratos

| Archivo | Qué describe |
|---|---|
| [catalog-api.yaml](./contracts/catalog-api.yaml) | Perfil, recursos, fotos, inventario, ofertas y catálogo público |
| [reservations-api.yaml](./contracts/reservations-api.yaml) | Horario y bloqueos |
| [internal-api.yaml](./contracts/internal-api.yaml) | Llamadas entre servicios |

Quien no es del negocio recibe 404. Un miembro puede leer; al cambiar recibe 403. Editar con una `version` vieja da 409
con los datos actuales.

## Fases

Cada una termina con commit, pruebas y algo que Anthony ve en `https://localhost`.

| Fase | Qué se hace | Qué ves | Cómo lo compruebas |
|---|---|---|---|
| 1 | `svc-catalog`, nombre público, aviso de privacidad nuevo, barra de progreso | En tu negocio, "Nombre público" | Lo guardas y recargas; el panel muestra los nombres anteriores; aceptas el aviso |
| 2 | Volumen `fotos` y logo | Logo o iniciales | Subes una foto grande de celular y la ves reducida; medición de memoria |
| 3 | Registrar espacios con fotos (CU-O-005) | "Mis recursos" | Creas una sala con 3 fotos; queda en borrador |
| 4 | Equipos, mobiliario, servicios y personal (CU-O-006) | 50 sillas con códigos | Registras 50 sillas y un sonidista |
| 5 | Inventario (CU-O-008) | Existencias e historial | Entrada de 10, baja de 1; no deja bajar más de lo que hay |
| 6 | `svc-reservations`: horarios y bloqueos (CU-O-007) | Horario semanal | Sábado 18:00 a 02:00 y un bloqueo por mantenimiento |
| 7 | Publicar y catálogo público (CU-O-009) | El catálogo sin sesión | Publicas, lo ves en ventana privada, suspendes el negocio desde el panel y desaparece |
| 8 | Cierre | Todo junto | Celular desde 320 px, medición, comando de comprobación y lista a mano |

`tasks.md` tendrá de 30 a 50 tareas para estas fases.

**Fase 1 (programada el 2026-12-27)**: el puerto interno y los tokens pasaron a `packages/service-kit`, para que los
tres servicios usen lo mismo. El puerto interno de `svc-organizations` publica por ahora solo `access`; `visibility`
llega con el catálogo público. Con un token que no vale, la respuesta sigue siendo 403, como desde R1.
En la revisión se decidió que el nombre público lleve al menos una letra o un número y ningún carácter que no se vea (evita
nombres en blanco o que imiten a otro), y que repetir el nombre ya guardado no sea un choque de versión.

### Decidido al programar la fase 3 (registrar espacios)

- En esta fase solo existe la clase `SPACE`. El tipo de espacio es su `categoryCode`; `espacio_detalle` no lo repite.
- La lista de categorías es la de la especificación y la carga la migración. No hay «otro».
- El navegador crea el id de cada foto, así repetir una subida no la duplica. El archivo del volumen tiene otro id, que
  crea el servidor (`archivo_id`). La limpieza diaria cuenta los logos y las fotos de recursos.
- Las filas de fotos de un recurso se cambian con el recurso bloqueado: dos subidas a la vez no pasan de 10. Subir,
  ordenar o quitar fotos no cambia la `version` del recurso, así no hay choques falsos con los datos del espacio.
- Logos y fotos comparten el mismo turno: una foto a la vez en todo el servicio.
- País y zona horaria se copian del establecimiento al registrar y al mover; provincia y ciudad se leen de él.
- Límites técnicos: aforo hasta 100 000 y área hasta 1 000 000 m².
- La pantalla pide al menos una foto para registrar; el servidor la exigirá al publicar (fase 7), igual que no dejar
  quitar la única foto de una oferta publicada.
- El navegador también crea el id del recurso: si se pierde la respuesta, reintentar no registra otro, y lo que se corrigió
  antes de reintentar se guarda en el mismo.
- Si otra persona cambió el mismo dato que se está escribiendo, la pantalla sigue sobre la versión que se abrió aunque
  lleguen datos nuevos (por ejemplo, al mover una foto): al guardar avisa del choque. Solo después se pasa a la nueva.
- El aforo se escribe sin puntos ni comas y el área con 2 decimales como máximo: "1.000" no se adivina.
- En las descripciones, los caracteres que no se ven se quitan en lugar de rechazarse; en los textos cortos se rechazan.
- `measure-r3.mjs` sube también fotos de espacios. Fuera de Docker, con un límite real de 384 MB: 297, 319 y 321 MB (84 %)
  en tres pasadas seguidas, sin cierres. En la PC, 65,5 % (ADR 0011): el límite no cambia.

### Decidido al programar la fase 4 (equipos, mobiliario, servicios y personal)

- Servicios y personal guardan en `recurso.cantidad` cuántos atienden a la vez (de 1 a 1000), y se cambia al editar. En
  equipos y mobiliario la cantidad son sus unidades: al editar no se acepta (`QUANTITY_NOT_EDITABLE`); la cambiarán los
  movimientos de la fase 5.
- Repetir el registro con el mismo id no crea más unidades. Si la clase o la cantidad de unidades llegan distintas, no
  se guarda nada y se responde 409 `ALREADY_REGISTERED` con lo que quedó; la pantalla lo dice y conserva lo demás.
- Los códigos son `SIL-0001`, con un comienzo por categoría (PRO, PAR, PAN, MIC, SIL, MES, CAR, TAR), y saltan los que el
  negocio ya usa. Cambiar de categoría no cambia los códigos ya creados.
- Todo lo que escribe códigos toma antes el turno del negocio en la base: dos registros a la vez no eligen el mismo. La
  unicidad sin distinguir mayúsculas la garantiza un índice sobre `codigo_clave`.
- Cambiar un código envía también el que se veía (`previousCode`): si otra persona lo cambió, 409 `VERSION_CONFLICT`
  con el actual. Un código repetido responde 409 `CODE_TAKEN`; las unidades de recursos archivados conservan el suyo.
- Las unidades se ven de 50 en 50. Mover el recurso entero mueve sus unidades.
- La pantalla pide al menos una foto para un equipo o mobiliario, como en un espacio; en servicios y personal es
  opcional. Sin foto se muestra un dibujo propio de la categoría.
- Los dos registros se abren desde "Mis recursos": "Registrar un espacio" y "Registrar equipo, mobiliario, servicio o
  personal". La clase no se cambia después.

### Decidido al programar la fase 5 (inventario)

- Solo equipos y mobiliario tienen inventario. La cantidad de un servicio se sigue cambiando al editarlo.
- **Qué motivos valen con cada tipo** (la especificación da la lista, no la combinación; también lo exige la base):
  entrada: compra, devolución u otro; salida: devolución u otro; baja: daño, pérdida, desuso u otro; ajuste: corrección
  de conteo u otro; traslado: traslado u otro.
- Salida, baja, ajuste que resta y traslado se piden por cantidad o eligiendo las unidades. Por cantidad salen las de
  número más alto que estén en el establecimiento del recurso; las de otro local solo se mueven eligiéndolas.
- Una entrada y un ajuste que suma crean unidades nuevas. Un error al dar de baja se corrige así: la unidad retirada no
  vuelve y su código no se reutiliza.
- El tope de 1000 cuenta las unidades que están en el inventario, no las retiradas.
- Las unidades retiradas (`retirado_en`) no se listan ni se pueden cambiar; sus códigos se ven en el historial.
- El navegador crea el id del movimiento. Repetirlo con los mismos datos responde 201 sin mover nada; con otros, 409
  `MOVEMENT_MISMATCH`. La nota se compara solo mientras existe: de una nota quitada no queda nada, ni un resumen.
  Si se pierde la respuesta, la pantalla lo dice y reintenta lo mismo sin volver a comprobar las existencias, que ya
  pudieron cambiar.
- El servicio admite cuerpos de 64 KB, como el gateway: elegir 1000 unidades ocupa unos 40 KB.
- El historial lo protegen los permisos (`SELECT`, `INSERT`) y disparadores que rechazan editarlo, borrarlo o vaciarlo,
  también a quien migra. La nota va en su tabla y solo se puede quitar.
- Mover el recurso entero anota un traslado con las unidades que cambian de lugar, en la misma transacción.
- Registrar un recurso no anota un movimiento, y los recursos anteriores empiezan sin historial.
- El historial lo ve quien administra, aunque el negocio no esté verificado; registrar y quitar notas exige verificación.
  Los nombres se piden a identidad en cada consulta; si no responde, sale sin ellos.
- La pantalla muestra cómo quedarían las existencias antes de guardar; el servidor vuelve a comprobarlo todo.
- `afterStockChange` (en `inventory.service.ts`) es el lugar donde la fase 7 pausará la oferta; hoy no hace nada.

### Decidido al programar la fase 6 (horarios y bloqueos)

- La base suma la tabla `horario` (una fila por recurso con su `version`), para no pisar lo que guardó otra persona,
  también cuando el horario quedó vacío.
- Los tramos que se cruzan se unen en la semana circular; los que solo se tocan se quedan aparte, pero cuentan como
  seguidos para el mínimo de horas. Guardar otra vez lo mismo que ya está responde 200 sin cambiar la versión.
- El acceso interno al catálogo devuelve además `role`, para que un miembro pueda leer. Un recurso archivado responde
  404, así que sus horarios y bloqueos dejan de verse (no se borran).
- **No está en la especificación**: no se puede bloquear un periodo que ya terminó, y un recurso admite hasta 200
  bloqueos sin terminar.
- El navegador crea el id del bloqueo. Repetirlo con los mismos datos responde 201 sin crear otro; con otros datos, o si
  ya se anuló, 409 `BLOCK_MISMATCH`.
- El bloqueo guarda instantes: si el recurso se muda de zona horaria, sigue en el mismo momento y se muestra con la hora
  nueva. El horario son horas del reloj, así que se mantiene igual en la zona nueva.
- Hasta la fase 7 no hay ofertas: el catálogo responde siempre sin publicar, y la regla del mínimo de horas está probada
  con datos simulados.
- La pantalla pone horario y bloqueos en la ficha de cada recurso ya registrado; un miembro solo los lee.
- Al revisar: un bloqueo responde cuántas unidades tiene (`unitCount`), no sus ids. Con 200 bloqueos de 1000 unidades la lista
  pesaba 7,7 MB y seis vistas a la vez agotaban la memoria del servicio (256 MB); ahora pesa 25 KB y 75 vistas llegan a
  173 MB. Quien necesite los ids, como R4, los lee en la base, no de esa lista.

### Decidido al programar la fase 7 (publicar y catálogo público)

- El buscador queda para R4: solo se filtra por categoría (`?type=` en la API, `?categoria=` en la dirección de la web).
  Salón de eventos, terraza y cancha van dentro de «Salas».
- La portada conserva la cabecera con las cuentas, muestra el catálogo y debajo deja el tablero de ejemplo hasta R4. No
  lleva contador de opciones ni sección de ciudades.
- La oferta se guarda y se publica sobre la versión que se abrió. Publicar guarda antes lo escrito y responde de una vez
  todo lo que falta.
- Una parte del catálogo revisa hasta 200 publicaciones; si todas están ocultas puede llegar vacía con `next`, y la web
  ofrece «Ver más».
- Las relacionadas salen solo en espacios: se miran las 40 más recientes del mismo negocio en esa ciudad y se muestran 8.
- No se puede quitar la única foto de una oferta publicada (409 `PHOTO_REQUIRED`), salvo en servicios. Sin unidades, la
  oferta se pausa sola.
- El límite de Nginx tiene su recorrido en el proyecto `limite` de Playwright, que corre al final para no frenar a los demás.
- Reservar todavía no existe: sin sesión pide entrar y vuelve a la oferta; con sesión lo dice.
- Al revisar: el servicio no distingue mayúsculas en la ruta y Nginx sí, así que `/PUBLIC/offers` pasaba sin límite. Las
  rutas públicas de Nginx tampoco las distinguen ahora, y el recorrido del límite prueba las dos formas.
- Al revisar: si la oferta se publica mientras se guardaba como borrador, el guardado se rechaza (409): su mínimo de horas
  no se había comprobado con el horario.
- Al revisar: `schema.prisma` decía que al borrar un recurso su registro quedaba sin recurso, y la base no deja borrarlo.
  Manda la base (`onDelete: Restrict`); no hace falta otra migración.
- Al revisar: en el celular, el precio y «Reservar» van justo después de las fotos; «Volver al catálogo» regresa a la
  categoría que se veía; lo elegido va en petróleo; la hora del lugar se dice con su nombre.

### Decidido al programar la fase 8 (cierre)

- La medición del catálogo levanta su propia copia del proyecto (`spaceglobal-medicion`, puertos 8444 y 8081) y borra solo
  sus tres volúmenes, por su nombre. Las ofertas se copian en la base a partir de 25 publicadas de verdad.
- El recorrido de punta a punta marca como verificado, directamente en la base local, solo el negocio que acaba de crear, y
  al terminar lo deja suspendido para que no quede en tu catálogo (Anthony, 2026-12-28). Fuera de esta PC se omite.
- Al revisar: el recorrido también deja pausada su oferta. El catálogo revisa hasta 200 publicaciones por parte: las
  ocultas de unas 50 comprobaciones habrían dejado la portada vacía, solo con «Ver más».
- Al revisar: cortar la medición con `Ctrl + C` apaga y borra la copia; antes seguía encendida y volvía a arrancar con
  Docker. El resultado y, si algo falla, los registros quedan en `out/medicion/`.

## Cambios en lo que ya existe

- `svc-identity`: dos tokens internos nuevos con rutas limitadas, y el aviso de privacidad nuevo (la versión que siga a la
  vigente, porque el panel pudo publicar otra).
- `svc-organizations`: puerto interno 3001 con dos rutas.
- Compose, Nginx, `secrets:dev`, `db:init:catalog`, `db:init:reservations` y el comando de comprobación. En tu PC las bases
  nuevas se crean **sin borrar** `pgdata` ni `documentos`.

## Revisión de la constitución

| Principio | Cómo se cumple |
|---|---|
| II y III | Cada fase de punta a punta; cada esquema con su dueño; entre servicios solo ids y API |
| IV | PostgreSQL es la verdad; sin Redis. La restricción de reservas dobles llega en R4 |
| V y VII | Permisos en el servidor, Zod y OpenAPI. Sin eventos en R3, así que no hay outbox |
| VIII | Precio en `numeric` con moneda; instantes en `timestamptz`; zona del lugar |
| IX | Finalidades en la especificación; aviso antes de pedir el logo; el público no recibe datos de personas |

Pendiente de ASVS nivel 2, igual que en R2: tokens internos fijos y sin TLS dentro de la red de Docker; se resuelve antes
de repartir servicios entre máquinas.

## Decidido por Anthony (2026-12-27)

1. `svc-reservations` se crea en R3, en la fase 6, solo con horarios y bloqueos.
2. Si se trasladan 10 de 50 sillas a otro local, la oferta muestra 40 y el panel avisa de las otras 10.
3. Si `svc-organizations` no responde, el catálogo público se detiene un momento.
