# Feature Specification: Reservaciones (R4)

**Feature Branch**: `005-reservations`
**Created**: 2026-12-28
**Status**: Aprobada por Anthony Arana el 2026-12-28, con las correcciones de la revisión.
**Input**: buscar, cotizar y reservar sin reservas dobles, con pago simulado.

**Trazabilidad**: CU-O-010, 011, 012, 013 y 015a; RF-O-010 a 013 y 015; HU-O-010 a 013 y 015 · RN-001, 002, 003, 005,
006, 007, 011, 013 y 014 · RNF-001, 002, 004, 008, 009, 010, 011, 014, 016, 019 y 020.
**Fuentes**: documento de arquitectura, sección 4.3 (D03), y `ROADMAP.md`, que manda cuando difieren (por ejemplo,
RF-O-013 pide varios recursos por reserva y aquí es uno). Guía visual: el artefacto de R4; lo que marca "Por decidir" y no
está aquí, no se hace.

## Clarifications

### Session 2026-12-28

Decisiones de Anthony:

1. La reserva se confirma sola si el horario está libre: el negocio no tiene que aceptarla.
2. El descuento de hora ociosa va en R4 y lo pone el negocio: qué días y horas, y cuánto.
3. Sin recargo por alta demanda: el precio publicado es siempre el máximo que se paga.
4. El horario se guarda 15 minutos mientras la persona termina de reservar y pagar.
5. Una reserva es de un solo recurso. Juntar sala, sillas y técnico llega con R10.
6. Anticipación mínima: la elige el negocio, de 2 horas a 7 días; 24 horas si no la cambia.
7. Tiempo libre entre reservas para limpiar o preparar: lo elige el negocio, de 0 a 2 horas; no se cobra ni se puede
   reservar.
8. A nombre de un negocio reservan sus administradoras y los miembros que ellas autoricen.

Respuestas al escribir este documento:

- Q: ¿Hasta cuándo en el futuro se reserva? → A: 90 días, igual para todos.
- Q: ¿Límites del descuento? → A: Del 5 % al 50 %, un solo porcentaje por oferta.
- Q: ¿Y las reservas hechas si el negocio se suspende o quiere archivar un recurso? → A: Al suspender, se anulan con
  devolución total simulada. Un recurso con reservas futuras no se puede archivar.
- Q: ¿Cómo se entera el negocio antes de los correos (R5)? → A: Lista "Reservas recibidas" con el número de nuevas.
- Q: ¿Se puede reservar lo del propio negocio? → A: No.
- Q: ¿Favoritos? → A: Fuera de R4.
- Q: ¿Qué ve el negocio de quien reserva? → A: Nombre y correo.
- Q: ¿Bloquear o dar de baja algo ya reservado? → A: No se permite; se muestran las reservas que estorban.
- Q: ¿Quién del negocio ve las reservas recibidas? → A: Solo las administradoras.
- Q: ¿El personal de SpaceGlobal ve reservas? → A: Todavía no; llega con Atención al cliente (R8).
- Q: ¿Se aceptan las reglas del lugar antes de pagar? → A: Sí.
- Q: ¿Cuántos horarios puede tener guardados una persona? → A: Uno.
- Q: ¿Qué comisión se anota en cada reserva? → A: 10 %. Todavía no se cobra ni se descuenta.

Al revisar (aprobado por Anthony):

- Q: ¿Alguien puede guardar el mismo horario una y otra vez sin pagar? → A: Máximo 10 horarios guardados por hora y persona.
- Q: ¿Y las reservas de un negocio que vuelve a "Pendiente" por corregir su RUC? → A: Se mantienen; no entran nuevas. Solo se
  anulan al suspenderlo.
- Q: ¿Si se da de baja una unidad apartada y hay otra libre? → A: La reserva pasa sola a la otra y el cambio se hace.
- Q: ¿Cuántas franjas de descuento? → A: Una por oferta, en los días que elija.
- Q: ¿Un negocio sin nombre público puede reservar? → A: Una administradora lo escribe antes de su primera reserva.
- Q: ¿Y quien se equivoca al reservar? → A: En R4 no se cancela. R4B va antes de aceptar usuarios reales (`ROADMAP.md`).

## Quién hace qué

| Quién | Qué puede hacer |
|---|---|
| Persona sin cuenta | Buscar y ver disponibilidad y precio. Para reservar se le pide entrar |
| Persona con cuenta (cliente) | Reservar a su nombre, y ver sus reservas y su historial |
| Administradora de un negocio | Además: reservar a nombre del negocio, autorizar a sus miembros, ver las reservas que el negocio hizo y recibió, y configurar descuento, anticipación y tiempo libre |
| Miembro autorizado | Reservar a nombre del negocio y ver las reservas que hizo, mientras siga en él |
| Cuenta interna de SpaceGlobal | Nada en R4: no puede reservar (R2B, FR-006) |

Por nivel: en R4 solo entra lo **operativo**. Lo táctico (CU-T-007 ocupación, CU-T-009 cancelaciones) y lo estratégico
usan los datos que R4 deja guardados y llegan después (R12 y R13).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Buscar lo que está libre (P1) · CU-O-010

Como cliente, quiero buscar por ciudad, fecha, horario, capacidad y precio, para encontrar opciones adecuadas.

1. **Given** una sala reservada el sábado de 10:00 a 12:00, **When** alguien busca salas ese sábado de 11:00 a 13:00,
   **Then** la sala no aparece.
2. **Given** una búsqueda para 20 personas, **When** se muestran resultados, **Then** no hay espacios con aforo menor.
3. **Given** 50 sillas, sin tiempo libre y con 30 reservadas de 14:00 a 16:00, **When** se piden 25 en ese horario,
   **Then** no aparecen; si se piden 20, sí.
4. **Given** una búsqueda sin nada libre, **When** se muestra, **Then** se sugiere cambiar la hora, la fecha o la cantidad.
5. **Given** un salón abierto hasta las 02:00, **When** se busca de 22:00 a 01:00, **Then** aparece, y se dice que termina al
   día siguiente.

### User Story 2 - Ver disponibilidad y precio (P1) · CU-O-011

Como cliente, quiero ver qué horas están libres y cuánto pagaré en total, para decidir.

1. **Given** una oferta, **When** se elige un día, **Then** cada media hora se ve libre, con descuento u ocupada.
2. **Given** $10 por hora con 30 % de descuento de 14:00 a 16:00, **When** se elige de 13:00 a 15:00, **Then** el total es
   $17 ($10 la hora normal y $7 la hora con descuento), y se ve el desglose.
3. **Given** un horario que no cumple el mínimo de horas, la anticipación o los 90 días, **When** se intenta reservar,
   **Then** se rechaza y se dice qué regla no cumple.

### User Story 3 - Reservar sin reservas dobles (P1) · CU-O-012

Como cliente, quiero reservar y pagar con la seguridad de que el horario es solo mío.

1. **Given** un horario libre, **When** elijo "Reservar", **Then** queda guardado 15 minutos, veo el tiempo que falta y para
   los demás aparece ocupado.
2. **Given** el horario guardado, **When** acepto las reglas del lugar y pago (simulado), **Then** la reserva queda
   confirmada sin que el negocio haga nada, y veo la dirección exacta.
3. **Given** dos personas que ven libre el mismo horario, **When** las dos eligen "Reservar" a la vez, **Then** exactamente
   una lo guarda; a la otra se le dice que alguien lo tomó, sin cobrarle, y se le ofrecen otros horarios.
4. **Given** 5 proyectores libres, **When** dos personas piden 3 cada una a la vez, **Then** solo una los consigue.
5. **Given** un pago ya enviado, **When** se repite (doble clic, recarga o corte de internet), **Then** hay una sola reserva
   y un solo pago.
6. **Given** que pasaron los 15 minutos, **When** intento pagar, **Then** no se cobra, y puedo guardar el horario otra vez si
   sigue libre.

### User Story 4 - Reservar a nombre de un negocio (P2) · CU-O-013

Como administradora, quiero que las personas que autorice reserven a nombre del negocio y verlo todo en un lugar.

1. **Given** un miembro sin autorización, **When** va a reservar, **Then** solo puede hacerlo a su nombre.
2. **Given** que lo autorizo, **When** reserva a nombre del negocio, **Then** la reserva aparece en la lista del negocio con
   su nombre.
3. **Given** que le quito la autorización, **When** intenta otra, **Then** se rechaza; las ya hechas siguen.
4. **Given** una persona que sale o es retirada del negocio, **When** abre sus reservas, **Then** ya no ve las que hizo a
   nombre de él; siguen en pie y las ven las administradoras.
5. **Given** una persona que pertenece al negocio que ofrece, **When** intenta reservarlo, a su nombre o a nombre de otro
   negocio, **Then** se rechaza.

### User Story 5 - Consultar reservas (P2) · CU-O-015a

Como cliente o negocio, quiero ver el estado y el historial de cada reserva.

1. **Given** mis reservas, **When** abro la lista, **Then** están separadas en próximas y pasadas.
2. **Given** una reserva confirmada cuyo horario terminó, **When** la consulto, **Then** está "Completada".
3. **Given** una reserva nueva a mi negocio, **When** entra una administradora, **Then** ve cuántas nuevas hay; al abrirla,
   deja de contar.
4. **Given** otra persona, **When** intenta abrir una reserva ajena, **Then** recibe "no existe".

### User Story 6 - Lo que configura y protege al negocio (P2)

Como administradora, quiero definir descuento, anticipación y tiempo libre, sin dañar lo ya reservado.

1. **Given** una oferta, **When** pongo un descuento de 60 % o de 3 %, **Then** se rechaza.
2. **Given** 1 hora de tiempo libre y una reserva hasta las 12:00, **When** alguien pide desde las 12:30, **Then** se
   rechaza; desde las 13:00, se acepta. Al revés también: con una reserva desde las 12:00, otra puede terminar hasta las 11:00.
3. **Given** una reserva futura, **When** bloqueo ese horario, doy de baja las unidades reservadas o archivo el recurso,
   **Then** se rechaza y veo qué reservas estorban; si otra unidad libre puede reemplazar a la que doy de baja, se acepta.
4. **Given** un negocio con 3 reservas futuras, **When** el personal va a suspenderlo, **Then** ve antes de confirmar que se
   anularán 3 y que no se recuperan; al confirmar, quedan "Anuladas", con devolución total simulada, y cada cliente lo ve en
   su reserva.
5. **Given** una sala con una reserva para 20 personas, **When** bajo su aforo a 15 o la paso a otro establecimiento,
   **Then** se rechaza y veo qué reservas estorban.

### Edge Cases

- La oferta se pausa o el negocio pierde la verificación mientras alguien paga: no se cobra y el horario se suelta.
- El negocio cambia el precio o el descuento durante los 15 minutos: se paga lo que se mostró al guardar.
- El negocio corrige su RUC y vuelve a "Pendiente": sus reservas confirmadas siguen y se cumplen.
- La persona elige otro horario teniendo uno guardado: el anterior se suelta.
- Un bloqueo y una reserva para el mismo horario llegan a la vez: solo entra uno.
- Una reserva puede pasar de la medianoche si el lugar sigue abierto.
- En Galápagos las horas son las de Galápagos, aunque quien reserva esté en el continente.

## Requirements *(mandatory)*

### Buscar y cotizar

- **FR-001**: El buscador MUST filtrar por ciudad, fecha, horario, categoría, aforo o cantidad y rango de precio por hora.
  Todos los filtros son opcionales, pero fecha, inicio y fin van juntos; el fin puede ser del día siguiente. Con ellos, solo
  muestra lo que se puede reservar, del total a pagar más bajo al más alto; sin ellos, sigue el orden del catálogo de R3. El
  rango de precio usa el precio por hora publicado.
- **FR-002**: La disponibilidad MUST salir del horario del lugar, los bloqueos, las reservas confirmadas, los horarios
  guardados, el tiempo libre y las existencias.
- **FR-003**: Se reserva por tramos de 30 minutos, seguidos y dentro del horario de atención, desde el mínimo de horas de la
  oferta hasta 24 horas.
- **FR-004**: El inicio MUST estar al menos a la anticipación del negocio y como máximo a 90 días, contados en la zona del
  lugar. Se comprueba al guardar el horario.
- **FR-005**: El total MUST ser la suma, por cada media hora, de la mitad del precio por hora, menos el descuento si cae en
  sus días y horas, por la cantidad. En dólares, con impuestos, redondeado al centavo una sola vez, al final. Se muestra el
  desglose, que suma el total.
- **FR-006**: El sistema MUST NOT cobrar nunca más que el precio publicado por las horas y la cantidad, con el mismo redondeo.
- **FR-007**: La portada MUST llevar el buscador en píldora (`docs/design/README.md`), con resultados reales, en lugar del
  tablero de ejemplo. Sus consultas y las de disponibilidad llevan el límite por dirección de R3 (FR-031).

### Guardar, pagar y confirmar

- **FR-010**: "Reservar" MUST guardar el horario 15 minutos, con su precio. Vencido, se suelta solo y queda "Vencida". Cada
  persona tiene como máximo un horario guardado, y puede guardar hasta 10 por hora; al superarlo se le dice cuánto falta.
- **FR-011**: **Nunca** MUST haber, para el mismo espacio o unidad, dos reservas o guardados que se crucen (contando el
  tiempo libre, que va después de cada reserva y vale también para la que llega antes), ni más reservado que las existencias, aunque lleguen a la vez (RN-001, RN-002). Lo mismo entre una reserva y
  un bloqueo o una baja. Lo MUST impedir la base de datos, no solo la pantalla.
- **FR-012**: Al confirmar MUST volver a comprobarse que la oferta sigue publicada, el negocio verificado y el
  establecimiento activo.
- **FR-013**: El pago es simulado: no se pide tarjeta ni se cobra. Repetir un pago MUST NOT duplicar la reserva ni el pago
  (RN-007). Un pago rechazado no confirma nada y el horario sigue guardado hasta vencer. Pasados **10 pagos rechazados**,
  ese guardado MUST NOT admitir más intentos y la página MUST explicarlo; el horario se suelta al vencer (decidido por
  Anthony el 2026-12-30).
- **FR-014**: En un espacio se indica cuántas personas, sin pasar el aforo (RN-003); en equipo, mobiliario, servicio o
  personal, cuántos, sin pasar las existencias.
- **FR-015**: Antes de pagar MUST mostrarse las condiciones de la oferta y el tipo de cancelación, y marcarse "Leí las
  reglas del lugar y las acepto". Se guarda el texto aceptado.
- **FR-016**: Cada reserva MUST guardar, sin cambiar después: precio y desglose, moneda, país, zona horaria, comisión
  (10 %), tipo de cancelación, condiciones, tiempo libre, quién la hizo y a nombre de quién (RN-005, 006, 011).
- **FR-017**: Quien reservó, y las administradoras de su negocio si fue a su nombre, MUST ver la dirección exacta solo con la
  reserva confirmada o completada.

### Negocios

- **FR-020**: Reservan a nombre de un negocio sus administradoras y los miembros autorizados por ellas. Puede un negocio
  pendiente de verificación; uno suspendido, no. Antes de su primera reserva necesita nombre público. Quien sale o es retirado pierde la autorización y deja de ver, desde su
  siguiente acción, las reservas hechas a nombre del negocio (R2, SC-006).
- **FR-021**: Quien pertenece al negocio que ofrece MUST NOT poder reservarlo.
- **FR-022**: Descuento opcional por oferta: del 5 % al 50 %, con los días de la semana y **una** franja de
  horas en que vale.
- **FR-023**: Anticipación mínima por negocio: de 2 horas a 7 días (24 horas si no se cambia). Tiempo libre por negocio: de
  0 a 2 horas, en pasos de 30 minutos (0 si no se cambia). Los cambios valen para reservas nuevas.
- **FR-024**: Con reservas confirmadas o guardadas sin terminar, MUST rechazarse: bloquear ese horario o quitarlo del horario
  semanal, dar de baja, trasladar o reducir lo que está reservado, bajar el aforo por debajo de las personas reservadas,
  pasar el recurso a otro establecimiento, archivarlo, y desactivar su establecimiento o cambiarle la zona horaria. Se muestran
  las reservas que estorban. Solo cuentan las que no han terminado. Si hay otra unidad libre
  en todo ese período, la reserva pasa a ella, queda en su historial y el cambio sí se hace. Pausar la oferta sí se puede: no entran nuevas y las hechas se cumplen.
- **FR-025**: Al suspender un negocio, sus reservas recibidas que no han empezado MUST anularse, con devolución total
  simulada y el aviso "El negocio no está disponible" (sin el motivo de la suspensión). Reactivarlo no las recupera. Antes
  de confirmar, el panel dice cuántas se anularán, sin mostrar sus datos. Desde la suspensión no se confirma ninguna, y las
  anulaciones terminan en menos de 1 minuto, también si un servicio falló y volvió.
- **FR-026**: Un negocio que deja de estar verificado sin ser suspendido MUST conservar sus reservas confirmadas; no entran
  nuevas.

### Consultar

- **FR-030**: Estados: Guardada, Vencida, Confirmada, Completada (al terminar su horario) y Anulada. Cada cambio queda en un
  historial con fecha y quién (RN-014). Nada se borra (RN-013).
- **FR-031**: Cada quien ve solo lo suyo, según "Quién hace qué". Las administradoras del negocio que ofrece ven el nombre y
  el correo de quien reservó, y el nombre de su negocio si reservó por uno.
- **FR-032**: "Reservas recibidas" MUST mostrar cuántas nuevas hay; una deja de ser nueva cuando una administradora la abre.

### Calidad

- **FR-040**: Las pantallas MUST cumplir WCAG 2.2 AA, funcionar desde 320 px, tener sus textos en archivos de idioma, usar
  siluetas de carga y decir "negocio". El estado de cada hora no depende solo del color. El amarillo es solo para la hora
  ociosa.

### Privacidad

| Dato | Finalidad | Quién lo ve |
|---|---|---|
| Nombre y correo de quien reserva | Coordinar el alquiler | Quien reservó y las administradoras del negocio que ofrece |
| Dirección del establecimiento | Llegar, entregar o recibir | El negocio; quien reservó y las administradoras de su negocio, con la reserva confirmada |
| Fecha, horario, cantidad y precio | Cumplir la reserva y dejar evidencia | Quien reservó, las administradoras de su negocio si fue a su nombre, y las del que ofrece |

Antes de confirmar MUST decirse que el negocio verá su nombre y correo, y el aviso de privacidad MUST actualizarse. Quien no
es parte de la reserva nunca ve quién reservó.

### Key Entities

- **Reserva**: un recurso, un período, una cantidad, quién y a nombre de quién, lo guardado de FR-016 y su estado.
- **Pago simulado**: el pago de una reserva, que no se duplica, y su devolución si se anula.
- **Historial de reserva**: cada cambio de estado; no se edita.
- **Descuento de hora ociosa**: porcentaje, días y horas de una oferta.
- **Reglas de reserva del negocio**: anticipación, tiempo libre y miembros autorizados.

## Success Criteria *(mandatory)*

- **SC-001**: Con 50 intentos a la vez sobre el mismo horario, se guarda exactamente uno, en el 100 % de las pruebas.
- **SC-002**: Repetir un pago 10 veces deja una reserva y un pago.
- **SC-003**: Buscar y ver disponibilidad tarda menos de 2 segundos en el 95 % de las veces, con 5000 ofertas (RNF-004).
- **SC-004**: Una persona con cuenta reserva, desde la búsqueda, en menos de 3 minutos.
- **SC-005**: Ninguna prueba logra ver una reserva ajena, ni la dirección sin haber reservado, ni las del negocio del que salió.

## Assumptions

Revisadas y aprobadas el 2026-12-28:

- La anticipación y el tiempo libre son **uno por negocio**, no uno por oferta (lectura literal de las decisiones 6 y 7).
- Una reserva dura como máximo 24 horas seguidas.
- Se paga lo mostrado al guardar, aunque el precio cambie en esos 15 minutos.
- Los resultados con fecha y horario se ordenan por precio, como en la guía visual.
- Igual que bloquear, tampoco se puede quitar del horario semanal una hora reservada, ni desactivar el establecimiento.
- Un negocio suspendido no reserva como cliente; las reservas que hizo a otros se mantienen. Las de una cuenta bloqueada
  también.
- Una reserva ya empezada no se anula al suspender el negocio.
- El tiempo libre solo cuenta entre reservas: puede quedar fuera del horario de atención o sobre un bloqueo.
- Corregir la dirección del establecimiento sí se puede: quien reservó ve la vigente.
- R4 no pide dirección de entrega: equipos, personal y logística se coordinan por correo (las entregas son R9).
- El correo que ve el negocio aún no está confirmado (R5).

## Fuera de alcance

Cambiar o cancelar por el cliente o el negocio (R4B): hasta entonces, una reserva confirmada solo se anula por suspensión.
Pagos, comisiones y reembolsos reales (R7, R7B), facturas (R7C), correos (R5), mensajes (R4D), reseñas (R6), varios recursos
en una reserva y extras (R10), recargo por alta demanda, favoritos, reservas repetidas o por varios días, otras monedas y
países, operador interno de reservas (R8), reportes (R12), mapa y app móvil.
