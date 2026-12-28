# Feature Specification: Catálogo (R3)

**Feature Branch**: `004-catalog`
**Created**: 2026-12-27
**Status**: Aprobada por Anthony Arana el 2026-12-27, con las correcciones de la revisión.
**Input**: publicar espacios y recursos con foto, precio y horario, llevar su inventario, y el logo del negocio.

**Trazabilidad**: CU-O-005 a CU-O-009, RF-O-005 a RF-O-009, HU-O-005 a HU-O-009 · RN-001, RN-002, RN-003, RN-010, RN-011,
RN-013, RN-014 · RNF-001, 002, 004, 008, 009, 010, 011, 014, 016, 019 y 020.
**Fuentes**: documento de arquitectura, sección 4.2 (D02), y `ROADMAP.md`, que manda cuando difieren.

## Clarifications

### Session 2026-12-27

- Q: ¿SpaceGlobal publicará espacios propios? → A: Si los tiene, se registra como un negocio más, con las mismas reglas.
- Q: ¿Cómo se publican, por ejemplo, 50 sillas? → A: Una oferta por tipo de silla (de oficina, decorada…), con su
  cantidad y un precio por silla y por hora. Quien alquila pide cuántas necesita. Sin paquetes fijos.
- Q: ¿Un horario puede pasar de la medianoche? → A: Sí. Por ejemplo, sábado de 18:00 a 02:00 del domingo.
- Q: ¿Cuál es el alquiler mínimo? → A: Lo elige cada negocio en cada oferta, desde 1 hora.
- Q: ¿El precio incluye impuestos? → A: Sí. Siempre se muestra el precio final.
- Q: ¿Qué devuelve cada tipo de cancelación? → A: La tabla de FR-023. Si incumple el negocio, se devuelve todo.
- Q: ¿Quién ve el catálogo? → A: Cualquiera, sin cuenta. Al querer reservar sin sesión, se le pide entrar.

## Quién hace qué

| En el documento | En el sistema |
|---|---|
| Propietario de espacios (AE-03), proveedor de recursos (AE-04), administrador de espacios (RO-02) y encargado de inventarios (RO-03) | Quien **administra** un negocio verificado |
| — | **Miembro** del negocio: ve el catálogo y el inventario de su negocio; no cambia nada |
| Cliente | Cualquiera ve lo publicado; reservar llega en R4 |

### Por nivel

| Nivel | Casos de uso | En R3 |
|---|---|---|
| Operativo | CU-O-005 a CU-O-009 | Todo lo de este documento |
| Táctico | CU-T-008 (planificar disponibilidad), CU-T-016 (uso del inventario) | Nada nuevo. Necesitan reservas: después de R4. R3 deja guardados horarios y movimientos |
| Estratégico | CU-E-006 (capacidad ociosa por región) | Nada nuevo. Después de R4. Cada oferta queda ligada a país, provincia y ciudad |

SpaceGlobal no revisa cada oferta antes de publicarse: basta con que el negocio esté verificado. Ocultar una publicación
concreta llega con la moderación (R3B); mientras tanto, se puede suspender el negocio (R2B).

## Qué se puede publicar

| Clase | Ejemplos | Cantidad | Unidades |
|---|---|---|---|
| Espacio | Sala, oficina, auditorio, salón de eventos, terraza, cancha | Siempre 1 | El espacio mismo |
| Equipo | Proyector, parlante, pantalla, micrófono | La que tenga | Cada una con su código |
| Mobiliario | Sillas, mesas, carpas, tarimas | La que tenga | Cada una con su código |
| Servicio de logística | Transporte, montaje y desmontaje | Cuántos puede atender a la vez | Sin unidades |
| Personal técnico | Sonidista, iluminador | Cuántos puede atender a la vez | Sin unidades |

Las herramientas de trabajo (taladros, escaleras) no se publican. La lista de categorías la fija el sistema.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar un espacio (Priority: P1) · CU-O-005

Como quien administra un negocio verificado, quiero registrar mis salas y locales con sus datos y fotos, para alquilarlos.

**Independent Test**: registrar un espacio con fotos y verlo en el catálogo interno del negocio.

1. **Given** un negocio verificado con un establecimiento activo, **When** registra un espacio con tipo, aforo, área,
   características y de 1 a 10 fotos, **Then** queda guardado como borrador, sin verse fuera del negocio.
2. **Given** un negocio sin verificar, o un miembro, **When** intenta registrar, **Then** no puede y se le explica por qué
   (negocio) o no ve la opción (miembro).
3. **Given** una foto grande de un celular, **When** la elige, **Then** la página la reduce antes de subirla.
4. **Given** un archivo que no es una imagen admitida o que no se puede reducir, **When** lo sube, **Then** se rechaza con
   el motivo.

### User Story 2 - Registrar equipos, mobiliario, servicios y personal (Priority: P1) · CU-O-006

**Independent Test**: registrar 50 sillas y ver 50 unidades identificadas.

1. **Given** un negocio verificado, **When** registra un equipo o mobiliario con cantidad 50, **Then** se crean 50 unidades
   con código propio, sin escribirlas una por una.
2. **Given** dos tipos de silla, **When** los registra, **Then** son dos recursos, cada uno con su cantidad y su precio.
3. **Given** un servicio o personal técnico, **When** lo registra, **Then** no se piden nombres ni fotos de personas, solo
   qué hace y cuántos puede atender a la vez. Sin foto, se muestra el dibujo de su categoría.
4. **Given** un equipo o mobiliario, **When** pide más de 1000 unidades, **Then** se rechaza y se le dice el máximo.

### User Story 3 - Publicar y mantener una oferta (Priority: P1) · CU-O-009

1. **Given** un recurso con un horario y, si es espacio, equipo o mobiliario, al menos una foto, **When** pone precio por
   hora con impuestos, mínimo de horas y tipo de cancelación y publica, **Then** aparece en el catálogo.
2. **Given** una oferta publicada, **When** la pausa, **Then** deja de verse de inmediato y no se pierde nada.
3. **Given** una oferta publicada, **When** cambia precio, condiciones o fotos, **Then** se ve el cambio y queda quién y
   cuándo lo hizo.
4. **Given** un negocio que deja de estar verificado (suspendido, o cambió su RUC o tipo), **Then** sus ofertas dejan de
   verse sin borrarse, y vuelven a verse cuando recupera la verificación.
5. **Given** dos administradores que editan lo mismo, **When** guarda el segundo, **Then** no pisa al primero: ve los datos
   actuales y conserva lo que escribió.

### User Story 4 - Definir horarios y bloqueos (Priority: P1) · CU-O-007

1. **Given** un recurso, **When** define los días y horas en que se alquila, **Then** se guardan en la hora del lugar.
2. **Given** un salón de fiestas, **When** pone sábado de 18:00 a 02:00, **Then** se guarda y se muestra que termina el
   domingo.
3. **Given** un horario, **When** bloquea un periodo por mantenimiento, uso interno u otro, para el recurso o para algunas
   unidades, **Then** ese periodo no cuenta como disponible.
4. **Given** un bloqueo que termina antes de empezar, **When** lo guarda, **Then** se rechaza. Dos horarios que se cruzan,
   también después de la medianoche, se unen en uno.

### User Story 5 - Llevar el inventario (Priority: P2) · CU-O-008

1. **Given** 50 sillas, **When** registra una entrada de 10, una salida, un traslado a otro establecimiento o una baja por
   daño, **Then** las existencias cambian y queda el movimiento con fecha, persona y motivo.
2. **Given** un movimiento guardado, **Then** nadie puede editarlo ni borrarlo; un error se corrige con un ajuste.
3. **Given** 3 unidades libres, **When** intenta dar de baja 4, **Then** se rechaza: las existencias nunca son negativas.

### User Story 6 - Ver el catálogo (Priority: P2)

1. **Given** una persona sin sesión, **When** abre el catálogo, **Then** ve las ofertas publicadas con foto, nombre, ciudad,
   precio final por hora y negocio; y en cada una, sus datos, fotos, horario, mínimo de horas, condiciones y cancelación.
2. **Given** una persona sin sesión, **When** elige "Reservar", **Then** se le pide entrar y, al hacerlo, vuelve a esa oferta.
3. **Given** una persona con sesión, **When** elige "Reservar", **Then** se le avisa que las reservas todavía no están.
4. **Given** cualquiera, **Then** nunca ve la dirección exacta, la razón social, el RUC ni datos del equipo del negocio.

### User Story 7 - Poner el logo del negocio (Priority: P3)

1. **Given** quien administra, **When** sube un logo, **Then** se ve en el negocio y en sus ofertas; puede cambiarlo o
   quitarlo.
2. **Given** un negocio sin logo, o una cuenta, **Then** se muestran sus iniciales.

### Edge Cases

- Se desactiva un establecimiento: sus ofertas dejan de verse hasta reactivarlo o trasladar el recurso.
- Un recurso queda sin unidades que ofrecer (baja, salida o traslado): la oferta se pausa sola.
- Se bloquea la cuenta de quien administra: el negocio y sus ofertas no cambian (R2B).
- Una foto o un logo se rechaza o la carga se corta: no queda nada a medias y lo anterior se conserva.
- Una oferta que ya no existe o está oculta responde "no encontrada".

## Requirements *(mandatory)*

### Recursos e inventario

- **FR-001**: Solo quien administra un negocio verificado MUST poder registrar, cambiar y publicar recursos (RN-010). Cada
  negocio ve y cambia solo lo suyo (RNF-020).
- **FR-002**: Todo recurso MUST pertenecer a un establecimiento activo, del que toma país, provincia, ciudad y zona
  horaria (Galápagos tiene la suya), y tener clase, categoría, nombre y descripción.
- **FR-003**: Un espacio MUST tener tipo y aforo; el área, el piso y las características son opcionales.
- **FR-004**: Cada unidad física de equipo y mobiliario MUST tener un código único dentro del negocio, generado por el
  sistema y que se puede cambiar. Un recurso MUST tener como máximo 1000 unidades.
- **FR-005**: El inventario MUST registrar entradas, salidas, ajustes, traslados y bajas, con cantidad o unidades,
  motivo de una lista, persona y fecha. La nota es opcional y se puede quitar. El historial es de solo inserción
  (RN-013, RN-014) y las existencias nunca son negativas (RN-002).
- **FR-006**: Nada del catálogo se borra: se archiva, y deja de verse.

### Horarios

- **FR-010**: Cada recurso MUST poder tener horarios semanales y bloqueos con fecha y tipo (mantenimiento, uso interno,
  otro), para todo el recurso o algunas unidades.
- **FR-011**: Las horas MUST guardarse y mostrarse en la zona horaria del lugar, en intervalos de 30 minutos.
- **FR-012**: Un horario semanal MUST poder terminar al día siguiente, hasta 24 horas después de empezar, y se puede
  atender las 24 horas todos los días. La página dice qué día termina. El mínimo de horas de la oferta (FR-020) MUST caber
  en el horario para poder publicar.

### Ofertas

- **FR-020**: Una oferta MUST tener título, precio base por hora y por unidad en dólares (mayor que cero, con su moneda),
  mínimo de horas (de 1 a 24; 1 si no se cambia), condiciones opcionales, tipo de cancelación y hasta 10 fotos JPG o PNG.
- **FR-021**: Sus estados MUST ser borrador, publicada, pausada y archivada. Cada recurso tiene una sola oferta.
- **FR-022**: Publicar MUST exigir negocio verificado, establecimiento activo, foto (FR-024), horario, precio, cancelación,
  existencias y el nombre público del negocio (FR-030).
- **FR-023**: La cancelación por parte del cliente MUST ser una de estas. En R3 se guarda y se muestra; se aplica en R4B.

  | Tipo | Devuelve todo | Devuelve la mitad | No devuelve |
  |---|---|---|---|
  | Flexible | Hasta 24 horas antes | — | Con menos de 24 horas |
  | Moderada | Hasta 3 días antes | De 3 días a 24 horas antes | Con menos de 24 horas |
  | Estricta | Hasta 7 días antes | De 7 a 3 días antes | Con menos de 3 días |

  Si quien incumple es el negocio, el cliente recupera todo.

- **FR-024**: Un espacio, un equipo o un mobiliario MUST tener al menos una foto. En un servicio o personal técnico la foto
  es opcional; sin ella se muestra el dibujo de su categoría.
- **FR-025**: El precio MUST ser el final, con impuestos, y la pantalla lo dice a quien lo pone y a quien lo ve. El desglose
  llega con las facturas (R7C).
- **FR-026**: Una foto que pese más de 5 MB MUST reducirse en el navegador antes de subirla. El servidor no acepta más de
  5 MB y comprueba cada imagen por su cuenta.

### Catálogo público y negocio

- **FR-030**: Antes de publicar, quien administra MUST elegir un **nombre público** del negocio. La razón social, el RUC y
  las direcciones siguen sin verse (R2): en una persona natural, la razón social es su nombre.
- **FR-031**: El catálogo público MUST mostrar solo lo publicado, en una lista por partes ("Ver más") y una página por
  oferta, de la más reciente a la más antigua. Se filtra por categoría (Todo, Salas, Oficinas, Auditorios, Equipos,
  Mobiliario, Personal y Logística); «Salas» reúne sala, salón de eventos, terraza y cancha. No hay buscador ni filtros
  de fecha u hora: llegan con R4 (decidido el 2026-12-28). La página de un espacio muestra además las otras ofertas del
  mismo negocio en esa ciudad.
- **FR-032**: Las fotos y el logo MUST publicarse sin los datos ocultos de la cámara, en especial la ubicación.
- **FR-033**: Quien publica MUST ver que las fotos no deben mostrar rostros, documentos ni placas, y que ni las fotos ni los
  textos deben llevar teléfonos, correos, direcciones ni enlaces.
- **FR-034**: Logo opcional, JPG o PNG de hasta 5 MB. Las cuentas muestran iniciales; las fotos de perfil no van en R3.
- **FR-035**: El personal que ve un negocio en el panel (`NEGOCIOS_VER`) MUST ver también su nombre público y los nombres
  anteriores, con fecha, para detectar a quien se haga pasar por otro.

### Calidad

- **FR-040**: Las pantallas MUST cumplir WCAG 2.2 AA, funcionar desde 320 px, tener sus textos en archivos de idioma y
  usar siluetas de carga. Cada foto tiene un texto alternativo.
- **FR-041**: MUST haber una barra fina de progreso al cambiar de pantalla (pedida el 2026-12-24).
- **FR-042**: Publicar, pausar, cambiar precios y mover inventario MUST quedar registrado con persona y fecha (RN-014).

### Privacidad

| Dato | Finalidad | Quién lo ve |
|---|---|---|
| Nombre público, logo, fotos, descripciones y condiciones | Ofrecer el recurso | Cualquiera, si está publicado |
| Persona que hizo cada cambio o movimiento | Saber quién respondió por él | Quienes administran el negocio |
| Dirección del establecimiento | Entregar o recibir | El negocio; el cliente, después de reservar (R4) |

El aviso de privacidad MUST actualizarse para decir que lo publicado lo ve cualquiera.

### Key Entities

- **Recurso**: lo que se alquila; de un negocio y un establecimiento. Si es espacio, con aforo y área.
- **Unidad**: cada objeto físico de un recurso, con su código y estado.
- **Movimiento de inventario**: cambio de existencias que no se edita.
- **Horario y bloqueo**: cuándo se puede alquilar y cuándo no.
- **Oferta**: precio, condiciones, cancelación, fotos y estado de un recurso.
- **Perfil público del negocio**: nombre público y logo.

## Success Criteria *(mandatory)*

- **SC-001**: Una persona publica un espacio, con las fotos listas, en menos de 5 minutos.
- **SC-002**: Registrar 50 sillas toma menos de 2 minutos; 1000 se guardan completas o no se guarda ninguna.
- **SC-003**: El catálogo y cada oferta se ven en menos de 2 segundos en el 95 % de las veces (RNF-004).
- **SC-004**: Ninguna prueba logra ver una dirección, razón social o RUC desde el catálogo, ni cambiar lo de otro negocio.
- **SC-005**: Un negocio que pierde la verificación deja de verse en la siguiente consulta.

## Assumptions

Propuestas que no se preguntaron, aprobadas con este documento:

- El negocio muestra un **nombre público** nuevo, no su razón social (FR-030).
- Cada recurso tiene una sola oferta, con hasta 10 fotos también si no es un espacio.
- Los miembros del negocio solo miran; no hay un papel aparte de encargado de inventario.
- El precio no varía según el día o la hora.
- "Ofrecerlos con un espacio" (HU-O-006) es mostrarlos junto a él; los paquetes llegan con eventos completos (R10).

## Fuera de alcance

Buscador y filtros (R4), reservas y pagos (R4), cambios y cancelaciones (R4B), comisiones (R7), destacados y promociones
(R7D), reseñas (R6), moderación (R3B), seguimiento de entregas y mantenimiento (R9), mapa y Google Calendar, app móvil y
herramientas de trabajo. La portada sigue con su tablero de ejemplo hasta que R4 dé la disponibilidad real.
