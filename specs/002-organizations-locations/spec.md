# Feature Specification: Organizaciones y ubicación

**Feature Branch**: `002-organizations-locations`

**Created**: 2026-12-24

**Status**: Aprobada por Anthony Arana el 2026-12-25

**Input**: Hoja de ruta: `ROADMAP.md` → entrada **R2** y sección "Empresas y ubicación (R2)". "Al crear la
cuenta, la persona elige su país (obligatorio) y puede elegir su provincia y su ciudad (opcionales). La cuenta
siempre es de una persona; al terminar el registro elige 'Buscar y alquilar' u 'Ofrecer mis espacios o servicios', o registra la empresa
después. La empresa tiene razón social, identificación fiscal única por país, ubicación y dirección; invita a
compañeros y les retira el acceso, y registra sus establecimientos con dirección, ubicación y zona horaria. Se
empieza solo con Ecuador."

**Trazabilidad**: CU-O-003 · RF-O-003 · HU-O-003 · CU-O-004 y RF-O-004 (solo verificación básica) · RN-010 ·
RN-011 · RN-013 · RN-014 · RN-021 · RN-022 · RNF-001, 002, 004, 008, 009, 010, 011, 014, 016, 019 y 020

## Clarifications

### Session 2026-12-24

- Q: ¿Cómo se invita a un compañero antes de que existan los correos (R5)? → A: Con un enlace de un solo uso
  para una sola persona, que vence a los 7 días y se puede cancelar. La administradora elige el papel al crearlo
  y lo comparte por su cuenta. Quien no tenga cuenta la crea y vuelve a la invitación. El correo no se usa como
  prueba de identidad, porque en R1 los correos no se confirman.
- Q: ¿Qué puede hacer cada papel? → A: Administradora: datos de la empresa, equipo y verificación; puede haber
  varias. Miembro: ve la empresa y registra y corrige establecimientos. Quién publica espacios se decide en R3.
- Q: ¿En qué consiste la verificación básica de CU-O-004? → A: En R2, solo comprobaciones automáticas (RUC con
  estructura válida y no repetido) y estado "pendiente", con el historial listo para los demás estados. Una
  empresa pendiente podrá alquilar (R4), pero no publicar. La revisión de documentos y quién la hace se
  especifican en R3, antes de publicar (RN-010).
- Q: ¿Se exige el dígito verificador del RUC? → A: Solo al RUC de personas naturales con cédula. En sociedades y
  entidades públicas no se rechaza por módulo 11, porque el SRI genera números válidos que no lo cumplen
  [1]. Se revisan 13 dígitos, provincia, tercer dígito y terminación.
- Se aceptan los supuestos sobre los cantones como ciudades, la geolocalización fuera de R2 y el RUC de
  persona natural.

### Session 2026-12-24 (revisión antes del plan)

- Privacidad: se publica una nueva versión del aviso de privacidad que incluye país, provincia, ciudad,
  pertenencia a empresas y RUC, y corrige la frase "No pedimos cédula", porque el RUC de una persona natural la
  contiene. Las cuentas existentes la ven al completar su país y queda constancia. Las versiones anteriores no
  se editan.
- Invitación: quien abre un enlace vigente ve, antes de aceptar, solo la razón social, el papel ofrecido y el
  nombre de quien invita. Es la única excepción a FR-034. Un enlace no vigente no muestra ningún dato.
- Equipo: una administradora puede cambiar el papel de otra persona, y cualquier persona puede salir de la
  empresa por su cuenta. Siempre queda al menos una administradora.
- Límites: como máximo 5 intentos de registrar una empresa por cuenta al día, cuenten o no como exitosos; los
  errores de formato del formulario no cuentan. La corrección del RUC tiene un límite igual, para que no sirva
  para averiguar qué RUC están registrados.
- Datos visibles: la administradora ve nombre, correo y papel de su equipo; el miembro, solo nombre y papel.
  Nadie ve el teléfono.
- Si una administradora corrige el RUC, la empresa vuelve a "pendiente" y queda en el historial.

### Session 2026-12-24 (revisión antes de las tareas)

- Invitaciones de quien deja de administrar: cuando a una administradora se le retira el acceso, sale de la
  empresa o pasa a miembro, se cancelan en ese mismo cambio todas las invitaciones pendientes que ella creó.
  Crear una invitación y retirar a su creadora no pueden cruzarse. Una persona retirada no puede volver con un
  enlace que ella creó (FR-046, SC-017).
- Enlace durante el registro: se conserva solo en la pestaña donde se abrió mientras la persona recarga, inicia
  sesión, crea su cuenta o completa su país. Se olvida al aceptar, rechazar, cerrar sesión o si el enlace no es
  válido. Nunca se guarda de forma permanente, en la barra de direcciones ni en los registros (FR-047, SC-018).
- RUC de persona natural con cédula: el tercer dígito puede ir del 0 al 6, siempre con dígito verificador válido,
  porque hay indicios de cédulas reales con 6. Como la persona declara el tipo de contribuyente, un 6 no se
  confunde con una entidad pública. Queda pendiente de confirmar con el Registro Civil (FR-012, SC-004).
- La dirección de cada establecimiento se protege como dato personal, igual que la de la empresa, porque puede
  ser un domicilio. Qué se muestra al público se decide en R3 (FR-033).
- Un establecimiento desactivado se puede reactivar, y queda constancia (FR-027, FR-032).

## User Scenarios & Testing *(mandatory)*

Todos los RUC de los ejemplos son ficticios.

### User Story 1 - Indicar mi país y mi ubicación (Priority: P1)

Como persona que crea una cuenta, quiero indicar mi país y, si quiero, mi provincia y mi ciudad, para que la
plataforma sepa en qué mercado estoy.

**Why this priority**: el país es la base de todo lo demás: la empresa, los establecimientos y, más adelante,
la moneda y la zona horaria de cada operación (RN-011). Las cuentas creadas en R1 deben completarlo.

**Independent Test**: crear una cuenta eligiendo Ecuador, Pichincha y Quito; crear otra solo con el país; y
entrar con una cuenta antigua sin país y comprobar que se le pide antes de continuar.

**Acceptance Scenarios**:

1. **Given** un visitante en el formulario de registro, **When** no elige país y envía, **Then** no se crea la
   cuenta y se le indica junto al campo que el país es obligatorio, conservando lo que escribió excepto la
   contraseña.
2. **Given** un visitante en el formulario de registro, **When** abre la lista de países, **Then** solo aparece
   Ecuador, que es el único país habilitado.
3. **Given** un visitante que eligió Ecuador, **When** abre la segunda lista, **Then** esta se llama
   "Provincia" y muestra solo las 24 provincias de Ecuador.
4. **Given** un visitante que eligió una provincia, **When** abre la lista de ciudades, **Then** solo aparecen
   los cantones de esa provincia, y puede escribir parte del nombre para filtrarlos, sin importar tildes ni
   mayúsculas ("quito", "Quitó" y "QUI" encuentran Quito).
5. **Given** un visitante que escribe en el buscador un nombre que no está en la lista, **When** intenta
   elegirlo, **Then** la lista dice que no hay resultados y no acepta el texto escrito como valor.
6. **Given** un visitante que ya eligió provincia y ciudad, **When** cambia de provincia, **Then** la ciudad se
   vacía; y si cambia de país, se vacían la provincia y la ciudad.
7. **Given** un visitante que no eligió provincia, **When** intenta elegir ciudad, **Then** la lista de ciudades
   no está disponible hasta que elija una provincia.
8. **Given** un visitante que solo elige el país, **When** envía el formulario completo, **Then** la cuenta se
   crea sin provincia ni ciudad.
9. **Given** una cuenta creada antes de este módulo, sin país, **When** la persona inicia sesión, **Then** se le
   pide su país (y, opcionalmente, provincia y ciudad) antes de usar cualquier otra página privada, y sus datos,
   consentimientos y sesiones se conservan.
10. **Given** una sesión abierta, **When** la persona abre "Mi cuenta", **Then** ve su país, provincia y ciudad,
    y puede corregirlos con las mismas reglas.
11. **Given** un segundo país de prueba cargado con su segunda lista llamada "Departamento", sus divisiones,
    ciudades, zonas horarias y su identificación fiscal, **When** se elige ese país, **Then** las mismas
    pantallas muestran "Departamento" y sus opciones, sin cambios en las pantallas.
12. **Given** un visitante en el formulario de registro, **When** revisa el aviso de privacidad antes de crear
    la cuenta, **Then** ve la nueva versión, que explica para qué se usan el país, la provincia, la ciudad, la
    pertenencia a empresas y el RUC, y ya no dice que no se pide la cédula; y queda constancia de esa versión.
13. **Given** una cuenta creada antes de este módulo, **When** completa su país al entrar, **Then** se le
    muestra la nueva versión del aviso de privacidad y queda constancia de qué versión vio y cuándo, sin
    cambiar las constancias anteriores.
14. **Given** la versión anterior del aviso de privacidad, **When** se consulta después de publicar la nueva,
    **Then** su texto sigue siendo exactamente el que se mostró.
15. **Given** un visitante que eligió la provincia de Pastaza, **When** escribe "puyo" en la lista de ciudades,
    **Then** aparece el cantón Pastaza con "Puyo" debajo, porque Puyo es su cabecera; al elegirlo, queda guardado
    el cantón Pastaza. De la misma forma, "sangolqui" encuentra Rumiñahui y "puerto ayora" encuentra Santa Cruz.

---

### User Story 2 - Registrar mi empresa (Priority: P1)

> En pantalla, la empresa se llama siempre **«negocio»** (decisión del 2026-12-24). En estos documentos y en el
> código, «empresa» y «negocio» son lo mismo.

Como propietario de espacios, quiero registrar mi empresa con sus datos fiscales y su dirección, para ofrecer
espacios en nombre de ella (HU-O-003).

**Why this priority**: es el núcleo de CU-O-003; sin empresa no hay a quién asociar los establecimientos ni,
en R3, los espacios publicados.

**Independent Test**: al terminar el registro elegir "Ofrecer mis espacios o servicios", registrar una empresa con un RUC de
estructura válida y comprobar que la persona aparece como administradora de esa empresa.

**Acceptance Scenarios**:

1. **Given** una persona que acaba de crear su cuenta, **When** llega al final del registro, **Then** se le
   pregunta "¿Qué quieres hacer primero?" con dos opciones: "Buscar y alquilar" y "Ofrecer mis espacios o
   servicios".
2. **Given** una persona que elige "Buscar y alquilar", **When** continúa, **Then** llega a "Mi cuenta" y más adelante
   puede registrar una empresa desde allí.
3. **Given** una persona que elige "Ofrecer mis espacios o servicios" o abre "Registrar mi negocio", **When** completa razón
   social, país, tipo de contribuyente, identificación fiscal, provincia, ciudad y dirección, **Then** se crea
   la empresa y la persona queda como su administradora.
4. **Given** una persona que deja vacío cualquiera de esos datos, **When** envía, **Then** no se crea la empresa
   y se indica junto a cada campo qué falta.
5. **Given** el país Ecuador, **When** la persona llena la identificación fiscal, **Then** el campo se llama
   "RUC" y el sistema rechaza, explicando el motivo, un número que no tenga 13 dígitos, cuyo código de provincia
   no exista, cuyo tercer dígito no corresponda al tipo de contribuyente declarado o que no termine en 001.
6. **Given** un RUC declarado de persona natural con cédula (tercer dígito del 0 al 6), **When** su dígito
   verificador no es válido, como en 1712345670001, **Then** el RUC se rechaza.
7. **Given** un RUC de sociedad privada o entidad pública con estructura válida, como 1790000000001, **When** su
   décimo dígito no cumple el módulo 11, **Then** el RUC se acepta igualmente [1].
8. **Given** que ya existe una empresa con el RUC 1790000000001 en Ecuador, **When** otra persona intenta
   registrar ese mismo RUC, **Then** el registro se rechaza y se le sugiere pedir una invitación a la
   administradora de esa empresa.
9. **Given** una persona que deja de completar el registro de la empresa, **When** vuelve más tarde, **Then** su
   cuenta sigue funcionando y puede registrar la empresa desde "Mi cuenta".
10. **Given** una empresa registrada, **When** una administradora corrige su razón social, RUC, ubicación o
    dirección, **Then** se aplican las mismas reglas que al registrarla y queda constancia de quién lo hizo.
11. **Given** una empresa registrada, **When** un miembro que no administra intenta corregir sus datos, **Then**
    se le niega, aunque envíe la petición sin pasar por la pantalla.
12. **Given** una empresa registrada, **When** se consultan sus datos, **Then** no tiene ningún tipo que la
    limite a ofrecer o a alquilar.
13. **Given** una cuenta que hizo 5 intentos de registrar una empresa en las últimas 24 horas, entre los que
    se crearon y los rechazados por RUC ya registrado, **When** intenta un sexto, **Then** se rechaza sin
    comprobar el RUC y se le informa cuánto falta para volver a intentar.
14. **Given** una cuenta con 4 intentos de registro en las últimas 24 horas, **When** envía el formulario con
    un campo vacío o un RUC de estructura inválida, **Then** el error se muestra y ese envío no cuenta como
    intento.
15. **Given** una administradora que hizo 5 intentos de corregir el RUC en las últimas 24 horas, cualquiera que
    fuera su resultado, **When** intenta un sexto, **Then** se rechaza sin comprobar el RUC y se le informa
    cuánto falta para volver a intentar.
16. **Given** una empresa, **When** una administradora corrige su RUC por otro válido y no registrado, **Then**
    la empresa vuelve a "pendiente de verificación" y el cambio queda en el historial de verificación.
17. **Given** un RUC declarado de persona natural con cédula cuyo tercer dígito es 6, como 1760000008001,
    **When** su dígito verificador es válido, **Then** el RUC se acepta como de persona natural.
18. **Given** el RUC 1760000000001, cuyo dígito verificador de cédula no es válido, **When** se declara de
    persona natural, **Then** se rechaza; y **When** se declara de entidad pública, **Then** se acepta, porque a
    las entidades públicas no se les exige el dígito verificador [1].

---

### User Story 3 - Registrar los establecimientos de la empresa (Priority: P2)

Como persona de una empresa, quiero registrar sus establecimientos con su dirección, ubicación y zona horaria,
para ofrecer espacios en varias ubicaciones (HU-O-003).

**Why this priority**: R3 publica cada espacio dentro de un establecimiento; necesita que la empresa exista.

**Independent Test**: registrar dos establecimientos de una misma empresa, uno en Quito y otro en Puerto Ayora,
y comprobar que cada uno muestra su propia zona horaria.

**Acceptance Scenarios**:

1. **Given** una empresa registrada, **When** una administradora o un miembro completa nombre, país,
   provincia, ciudad, dirección y zona horaria del establecimiento, **Then** el establecimiento queda
   registrado en esa empresa.
2. **Given** un establecimiento al que le falta cualquiera de esos datos, **When** se envía, **Then** no se
   registra y se indica qué falta.
3. **Given** un establecimiento en Pichincha, **When** se elige la provincia, **Then** se propone la zona
   horaria del Ecuador continental, que se puede revisar antes de guardar, entre las zonas horarias de Ecuador.
4. **Given** un establecimiento en Galápagos, **When** se elige esa provincia, **Then** se propone la zona horaria
   de Galápagos, distinta de la del Ecuador continental.
5. **Given** un establecimiento registrado, **When** una administradora o un miembro corrige sus datos o lo
   desactiva, **Then** el cambio se guarda y queda constancia de quién lo hizo y cuándo.
6. **Given** un establecimiento desactivado, **When** se consulta la lista de establecimientos de la empresa,
   **Then** sigue apareciendo como inactivo y no se ha borrado (RN-013).
7. **Given** una persona que no pertenece a la empresa, **When** intenta ver o cambiar sus establecimientos,
   **Then** se le niega el acceso.
8. **Given** un establecimiento desactivado, **When** una administradora o un miembro lo reactiva, **Then**
   vuelve a aparecer como activo, con los mismos datos que tenía, y queda constancia de quién lo reactivó y
   cuándo.

---

### User Story 4 - Invitar a mi equipo y retirar accesos (Priority: P2)

Como administradora de una empresa, quiero invitar a mis compañeros, cada uno con su propia cuenta, y retirarles
el acceso cuando dejen la empresa, para trabajar en equipo sin compartir contraseñas.

**Why this priority**: es lo que hace de la empresa algo distinto de una cuenta personal; sin esto, varias
personas compartirían una sola contraseña.

**Independent Test**: crear una invitación de miembro, aceptarla con una segunda cuenta, comprobar que esa
persona ve la empresa, retirarle el acceso y comprobar que ya no la ve.

**Acceptance Scenarios**:

1. **Given** una administradora, **When** crea una invitación y elige el papel (administradora o miembro),
   **Then** obtiene un enlace para copiar y compartir por su cuenta, que vence a los 7 días.
2. **Given** un enlace de invitación vigente, **When** una persona lo abre, **Then** antes de aceptar ve solo la
   razón social de la empresa, el papel ofrecido y el nombre de quien invita; no ve el RUC, la dirección, los
   establecimientos ni el equipo.
3. **Given** un enlace de invitación vigente, **When** una persona con sesión lo acepta, **Then** pasa a
   pertenecer a la empresa con el papel elegido, y el enlace deja de servir.
4. **Given** un enlace de invitación vigente, **When** lo abre alguien sin cuenta, **Then** puede crear su cuenta
   y, al terminar, vuelve a la invitación para aceptarla.
5. **Given** un enlace de invitación, **When** la persona lo rechaza, **Then** no pertenece a la empresa y el
   enlace deja de servir.
6. **Given** un enlace ya aceptado, rechazado, vencido o cancelado, **When** alguien lo abre, **Then** se le
   informa que la invitación ya no es válida, no ve ningún dato de la empresa ni de quien invitó y no obtiene
   acceso.
7. **Given** una invitación pendiente, **When** una administradora la cancela, **Then** el enlace deja de servir
   de inmediato.
8. **Given** una empresa, **When** una administradora revisa su equipo, **Then** ve el nombre, el correo y el
   papel de cada persona, y cada invitación con su papel, quién la creó, su estado y, si se aceptó, qué cuenta
   la aceptó y cuándo.
9. **Given** una empresa, **When** un miembro que no administra revisa el equipo, **Then** ve solo el nombre y
   el papel de cada persona; no ve correos ni invitaciones.
10. **Given** cualquier persona de la empresa, **When** revisa el equipo, **Then** no ve el teléfono de nadie.
11. **Given** un miembro de la empresa, **When** una administradora le retira el acceso, **Then** desde su
    siguiente acción ya no puede ver ni cambiar nada de esa empresa, y su cuenta personal sigue funcionando.
12. **Given** una administradora, **When** cambia el papel de otra persona de miembro a administradora o al
    revés, **Then** el cambio tiene efecto desde la siguiente acción de esa persona y queda constancia.
13. **Given** cualquier persona de la empresa, **When** decide salir por su cuenta y lo confirma, **Then** deja de
    pertenecer a la empresa desde ese momento, y su cuenta personal sigue funcionando.
14. **Given** una empresa con una sola administradora, **When** se intenta retirar su acceso, cambiar su papel a
    miembro o ella intenta salir, **Then** el sistema no lo permite y explica que antes debe haber otra
    administradora.
15. **Given** una empresa con varias administradoras, **When** una retira el acceso a otra, le cambia el papel o
    sale de la empresa, **Then** se permite.
16. **Given** una persona que pertenece a dos empresas, **When** entra, **Then** puede elegir en cuál trabajar y
    solo ve los datos de la empresa elegida.
17. **Given** un miembro que no administra, **When** intenta invitar, cancelar invitaciones, cambiar papeles o
    retirar accesos, **Then** se le niega, aunque envíe la petición sin pasar por la pantalla.
18. **Given** una administradora con invitaciones pendientes que ella creó, **When** se le retira el acceso,
    sale de la empresa o pasa a miembro, **Then** en ese mismo cambio todas esas invitaciones quedan canceladas y
    sus enlaces dejan de servir; las invitaciones creadas por otras administradoras siguen pendientes.
19. **Given** una persona a la que se le retiró el acceso, **When** abre con su cuenta un enlace que ella misma
    creó cuando era administradora, **Then** se le informa que la invitación ya no es válida, no ve ningún dato y
    no vuelve a pertenecer a la empresa.
20. **Given** una administradora que crea una invitación justo cuando otra le retira el acceso o le cambia el
    papel, **When** terminan las dos acciones, **Then** la invitación no llegó a crearse, o se creó y quedó
    cancelada con el retiro; nunca queda pendiente una invitación de alguien que ya no administra.
21. **Given** una persona sin sesión que abrió un enlace de invitación vigente, **When** en esa misma pestaña
    recarga la página, inicia sesión, crea su cuenta o completa su país, **Then** vuelve a la invitación sin
    tener que abrir el enlace otra vez.
22. **Given** un enlace de invitación conservado en una pestaña, **When** la persona acepta o rechaza la
    invitación, cierra sesión, o el enlace resulta no válido, **Then** el navegador ya no lo conserva; y en ningún
    momento aparece en la barra de direcciones después de abrirlo, pasa a otras ventanas ni queda en los
    registros.

---

### User Story 5 - Verificación básica de la empresa (Priority: P3)

Como plataforma, quiero que cada empresa tenga un estado de verificación con su historial, para que en R3 solo
las empresas verificadas puedan publicar ofertas (RN-010, RF-O-004).

**Why this priority**: R3 lo necesitará para decidir quién publica; en R2 basta con las comprobaciones
automáticas, el estado y su historial.

**Independent Test**: registrar una empresa, comprobar que queda "pendiente de verificación" y que el
historial guarda ese primer estado con su fecha y motivo.

**Acceptance Scenarios**:

1. **Given** una persona que registra una empresa, **When** el RUC no supera las comprobaciones automáticas
   (estructura válida y no repetido), **Then** la empresa no se crea.
2. **Given** una empresa recién registrada, **When** se consulta su estado, **Then** aparece como "pendiente de
   verificación".
3. **Given** una empresa pendiente, **When** se consulta su historial de verificación, **Then** tiene una
   entrada con el estado, la fecha, el responsable (el sistema) y el motivo ("comprobaciones automáticas
   superadas").
4. **Given** una administradora de la empresa, **When** abre la página de la empresa, **Then** ve su estado de
   verificación y una explicación: mientras esté pendiente podrá alquilar espacios, pero no publicarlos.
5. **Given** un miembro que no administra, **When** abre la página de la empresa, **Then** no ve el historial
   de verificación.
6. **Given** una empresa con cualquier estado de verificación, **When** una administradora corrige su RUC,
   **Then** la empresa vuelve a "pendiente de verificación" y el historial agrega una entrada con la fecha, la
   administradora como responsable y el motivo ("RUC corregido"), sin cambiar las anteriores.

### Edge Cases

- Dos personas registran el mismo RUC al mismo tiempo: solo se crea una empresa.
- La persona pulsa "Registrar empresa" dos veces seguidas: no se crean empresas repetidas.
- El RUC se escribe con espacios o guiones ("1790000000-001"): se compara sin ellos.
- La misma identificación fiscal en dos países distintos: se permite, porque la unicidad es por país.
- Un RUC de sociedad con secuencial de 7 dígitos, cuyo décimo dígito no es verificador: se acepta si su
  estructura es válida [1].
- Un país, provincia o ciudad deja de estar disponible: las cuentas, empresas y establecimientos que ya lo usan
  lo conservan y siguen funcionando.
- Alguien envía un país no habilitado, aunque no aparezca en la lista: se rechaza (RN-022).
- Dos personas abren el mismo enlace de invitación a la vez y aceptan: solo una pertenece a la empresa.
- Una persona que ya pertenece a la empresa abre una invitación: se le indica que ya es parte, no se duplica la
  pertenencia y el enlace sigue vigente para otra persona.
- La administradora abre su propio enlace de invitación: se le indica que ya pertenece a la empresa.
- Se retira el acceso a una persona mientras tiene la página de la empresa abierta: su siguiente acción se
  rechaza.
- Alguien prueba enlaces de invitación al azar: no puede adivinar uno vigente y el sistema limita los intentos
  desde el mismo origen.
- Dos administradoras corrigen los datos de la empresa a la vez: la segunda recibe un aviso de que los datos
  cambiaron y no los sobrescribe sin saberlo.
- Las dos únicas administradoras intentan a la vez retirarse el acceso, cambiarse el papel o salir de la
  empresa: queda al menos una.
- Una administradora intenta cambiar su propio papel: no puede; otra administradora debe hacerlo, o ella puede
  salir de la empresa si queda otra administradora.
- Alguien prueba muchos RUC registrando empresas o corrigiendo el RUC para averiguar cuáles existen: tras 5
  intentos en 24 horas, la cuenta no puede seguir probando.
- Una persona que salió de la empresa, o a la que se le retiró el acceso, recibe una invitación nueva: puede
  aceptarla y vuelve a pertenecer, con el papel de la nueva invitación.
- El RUC de una persona natural contiene su cédula: se protege como dato personal.
- Un RUC cuyo tercer dígito es 6 puede ser de una persona natural o de una entidad pública: se valida según el
  tipo que declara la persona.
- La dirección de un establecimiento puede ser el domicilio de una persona: se protege como dato personal, igual
  que la de la empresa.
- Una administradora pasa a miembro y sigue en la empresa: sus invitaciones pendientes se cancelan igualmente.
- Una administradora retirada guarda un enlace que ella creó y lo abre días después con su cuenta: el enlace ya
  no es válido.
- La persona abre el enlace de invitación y luego abre la plataforma en otra ventana: allí no aparece la
  invitación; tiene que seguir en la pestaña original o abrir el enlace otra vez.
- Se reactiva un establecimiento cuya ciudad dejó de estar disponible: conserva la que tenía, como cualquier dato
  que ya la usa.

## Requirements *(mandatory)*

### Functional Requirements

**Países y divisiones**

- **FR-001**: El sistema MUST ofrecer solo los países habilitados. Al inicio, solo Ecuador (RN-022).
- **FR-002**: Agregar un país MUST NOT exigir cambios en las pantallas ni en las reglas: basta con cargar el
  país, el nombre de su segunda lista (provincia, departamento o estado), sus divisiones, sus ciudades, sus
  zonas horarias y su tipo de identificación fiscal.
- **FR-003**: La segunda lista MUST llevar el nombre que corresponde al país elegido. Para Ecuador, "Provincia".
- **FR-004**: Cada lista MUST mostrar solo las opciones que pertenecen a la elección anterior, permitir buscar
  escribiendo parte del nombre sin distinguir tildes ni mayúsculas, y vaciarse cuando cambia la elección
  anterior. En la lista de ciudades, cada opción es un cantón y MUST poder encontrarse por el nombre del cantón o
  por el de su cabecera cantonal; la opción muestra el cantón y, debajo, su cabecera cuando tiene otro nombre (por
  ejemplo, "Pastaza" y debajo "Puyo"). Lo que se guarda es siempre el cantón. Cabecera agregada el 2026-12-24.
- **FR-005**: El sistema MUST aceptar solo valores de las listas; no se escriben países, provincias ni ciudades
  a mano.

**Ubicación de la persona**

- **FR-006**: Al crear la cuenta, la persona MUST elegir su país. La provincia y la ciudad son opcionales; la
  ciudad solo puede elegirse después de la provincia.
- **FR-007**: Una cuenta sin país MUST completarlo al iniciar sesión, antes de usar cualquier otra página
  privada. Su sesión, sus datos y sus consentimientos se conservan.
- **FR-008**: La persona MUST poder ver y corregir su país, provincia y ciudad en "Mi cuenta".

**Empresa**

- **FR-009**: Al terminar el registro, el sistema MUST preguntar "¿Qué quieres hacer primero?" con dos opciones:
  "Buscar y alquilar" y "Ofrecer mis espacios o servicios". La segunda lleva a registrar un negocio. La respuesta
  solo decide a qué pantalla ir: no se guarda ni limita la cuenta, y quien elige la primera puede registrar un
  negocio después. En pantalla se MUST decir "negocio" en lugar de "empresa".
- **FR-010**: La cuenta MUST seguir siendo siempre de una persona. Una empresa no inicia sesión: lo hacen las
  personas que pertenecen a ella.
- **FR-011**: Para registrar una empresa MUST pedirse razón social, país, tipo de contribuyente, identificación
  fiscal, provincia, ciudad y dirección. Todos son obligatorios. En Ecuador, los tipos son persona natural con
  cédula, persona natural extranjera sin cédula, sociedad privada y entidad pública.
- **FR-012**: La identificación fiscal MUST validarse según el país y el tipo de contribuyente que declara la
  persona. En Ecuador se llama RUC y el sistema comprueba que:
  - tenga 13 dígitos;
  - sus dos primeros dígitos sean un código de provincia válido;
  - su tercer dígito sea coherente con el tipo declarado: del 0 al 6, persona natural con cédula; 6, entidad
    pública; 9, sociedad privada o persona natural extranjera sin cédula;
  - termine en 001;
  - si es de persona natural con cédula, los diez primeros dígitos formen una cédula con dígito verificador
    (módulo 10) válido, también cuando el tercer dígito es 6.

  Como un tercer dígito 6 puede ser de una persona natural o de una entidad pública, el tipo declarado decide qué
  regla se aplica. A los RUC de sociedades privadas, entidades públicas y personas naturales extranjeras sin
  cédula no se les exige el dígito verificador por módulo 11, porque el SRI genera desde 2021 números válidos que
  no lo cumplen y recomienda no aplicar esa validación [1]. Modificado el 2026-12-24: se acepta el 6 en personas
  naturales con cédula porque hay indicios de cédulas reales con ese tercer dígito; queda pendiente de confirmar
  con el Registro Civil.
- **FR-013**: La identificación fiscal MUST ser única dentro de cada país, sin distinguir espacios ni guiones,
  incluso ante registros simultáneos.
- **FR-014**: Quien registra la empresa MUST quedar como su administradora.
- **FR-015**: Las administradoras MUST poder ver y corregir los datos de la empresa, con las mismas reglas que
  al registrarla.
- **FR-016**: Una misma empresa MUST poder ofrecer y alquilar espacios; el sistema no la clasifica como una u
  otra cosa.
- **FR-041**: El sistema MUST permitir como máximo 5 intentos de registrar una empresa por cuenta en 24 horas,
  cualquiera que sea su resultado (creada o rechazada por RUC ya registrado). Los envíos rechazados por errores
  de formato del formulario (campos vacíos o RUC de estructura inválida) no cuentan. Al superarlo, informa
  cuánto falta para volver a intentar, sin comprobar el RUC. Agregado el 2026-12-24.
- **FR-042**: El sistema MUST permitir como máximo 5 intentos de corregir el RUC por cuenta en 24 horas, con
  las mismas reglas de FR-041, para que la corrección no sirva para averiguar qué RUC están registrados.
  Agregado el 2026-12-24.

**Equipo**

- **FR-017**: Una administradora MUST poder crear invitaciones. Cada una es un enlace de un solo uso, para una
  sola persona, con el papel que ella elige (administradora o miembro), y vence a los 7 días.
- **FR-018**: Quien abre un enlace vigente MUST poder aceptarlo o rechazarlo con su propia cuenta, o crear una
  cuenta y volver a la invitación. Al aceptarlo o rechazarlo, el enlace deja de servir.
- **FR-019**: El sistema MUST NOT usar el correo de la persona para decidir a quién pertenece una invitación:
  vale para la cuenta que la acepte primero con el enlace.
- **FR-020**: Una administradora MUST poder ver el estado de cada invitación y qué cuenta la aceptó, cancelar
  las pendientes y retirar el acceso a cualquier persona de la empresa. El retiro tiene efecto inmediato y no
  afecta a la cuenta personal de esa persona.
- **FR-046**: Cuando una administradora deja de serlo, porque se le retira el acceso, sale de la empresa o pasa a
  miembro, el sistema MUST cancelar en ese mismo cambio, sin pasos intermedios, todas las invitaciones pendientes
  que ella creó en esa empresa. Las de otras administradoras no cambian. Crear una invitación MUST NOT poder
  cruzarse con el retiro de su creadora: o la invitación no se crea, o se crea y se cancela con el retiro. Así,
  una persona retirada no puede volver a la empresa con un enlace que ella creó. Agregado el 2026-12-24.
- **FR-021**: Una empresa MUST tener siempre al menos una administradora, también al retirar accesos, cambiar
  papeles o salir de la empresa, incluso cuando ocurren a la vez. Puede tener varias.
- **FR-037**: Una administradora MUST poder cambiar el papel de otra persona de la empresa, de miembro a
  administradora o al revés. No puede cambiar el suyo. El cambio tiene efecto desde la siguiente acción de esa
  persona. Agregado el 2026-12-24.
- **FR-038**: Cualquier persona de la empresa MUST poder salir de ella por su cuenta, después de confirmarlo. Su
  cuenta personal sigue funcionando. Agregado el 2026-12-24.
- **FR-039**: En la lista del equipo, una administradora MUST ver el nombre, el correo y el papel de cada
  persona; un miembro, solo el nombre y el papel. Nadie ve el teléfono de otra persona. Agregado el 2026-12-24.
- **FR-040**: Quien abre un enlace de invitación vigente MUST ver, antes de aceptar, solo la razón social de la
  empresa, el papel ofrecido y el nombre de quien invita. Un enlace aceptado, rechazado, vencido, cancelado o
  inexistente MUST NOT mostrar ningún dato de la empresa ni de quien invitó. Agregado el 2026-12-24.
- **FR-047**: Cuando alguien abre un enlace de invitación, el sistema MUST conservarlo solo en esa pestaña del
  navegador mientras la persona recarga la página, inicia sesión, crea su cuenta o completa su país, para que
  vuelva a la invitación sin abrir el enlace otra vez. MUST dejar de conservarlo al aceptar o rechazar la
  invitación, al cerrar sesión o si el enlace no es válido. El enlace MUST NOT guardarse de forma permanente en el
  navegador, quedar en la barra de direcciones después de abrirlo, pasar a otras ventanas ni aparecer en los
  registros. Agregado el 2026-12-24.
- **FR-022**: Una persona MUST poder pertenecer a varias empresas y elegir con cuál trabaja. Solo ve los datos
  de las empresas a las que pertenece (RNF-020).
- **FR-023**: Los papeles MUST permitir lo siguiente, y el sistema MUST verificarlo en el servidor aunque la
  pantalla ya lo haya impedido:

  | Acción | Administradora | Miembro |
  |---|---|---|
  | Ver los datos de la empresa | Sí | Sí |
  | Corregir los datos de la empresa | Sí | No |
  | Ver y corregir establecimientos, registrarlos, desactivarlos y reactivarlos | Sí | Sí |
  | Ver el equipo | Nombre, correo y papel | Nombre y papel |
  | Ver el teléfono de otra persona | No | No |
  | Invitar, cancelar invitaciones y retirar accesos | Sí | No |
  | Cambiar el papel de otra persona | Sí | No |
  | Salir de la empresa | Sí, si queda otra administradora | Sí |
  | Ver el estado y el historial de verificación | Sí | Solo el estado |

- **FR-024**: El sistema MUST limitar los intentos de abrir enlaces de invitación desde un mismo origen, para
  que no se puedan adivinar.

**Establecimientos**

- **FR-025**: Las personas de la empresa MUST poder registrar establecimientos con nombre, país, provincia,
  ciudad, dirección y zona horaria. Todos son obligatorios.
- **FR-026**: La zona horaria MUST elegirse entre las del país, y el sistema MUST proponer la que corresponde a
  la provincia elegida.
- **FR-027**: Las personas de la empresa MUST poder corregir, desactivar y reactivar establecimientos. Un
  establecimiento desactivado no se borra (RN-013) y, al reactivarse, conserva sus datos. Reactivación agregada
  el 2026-12-24.

**Verificación**

- **FR-028**: Antes de crear la empresa, el sistema MUST hacer las comprobaciones automáticas de FR-012 y FR-013.
- **FR-029**: Toda empresa MUST tener un estado de verificación. En R2 queda "pendiente" al registrarse; los
  demás estados y quién los asigna se definen en R3.
- **FR-030**: Cada cambio de estado MUST guardarse en un historial con fecha, responsable y motivo, sin
  sobrescribir los anteriores.
- **FR-031**: Las administradoras MUST poder ver el estado y el historial de verificación de su empresa, con la
  explicación de lo que permite cada estado.
- **FR-043**: Cuando una administradora corrige el RUC, la empresa MUST volver a "pendiente", cualquiera que
  sea su estado, y el historial MUST agregar ese cambio con fecha, responsable y motivo. En R2 la empresa ya está
  pendiente, pero la regla rige desde ahora para R3. Agregado el 2026-12-24.

**Privacidad y registro**

- **FR-032**: El sistema MUST registrar el registro y la corrección de empresas, el registro, la corrección, la
  desactivación y la reactivación de establecimientos, la creación, cancelación (también la automática de
  FR-046), aceptación y rechazo de invitaciones, los retiros de acceso, los cambios de papel, las salidas de la
  empresa, los cambios de verificación y los intentos rechazados por los límites de FR-041 y FR-042, con
  responsable, fecha y motivo, sin datos personales legibles (RN-014).
- **FR-033**: El RUC de una persona natural y la dirección de la empresa y de cada establecimiento MUST
  protegerse como dato personal, igual que el nombre y el correo (RN-021), porque el RUC contiene la cédula y una
  dirección puede ser un domicilio. Qué se muestra al público se decide en R3. Dirección del establecimiento
  agregada el 2026-12-24.
- **FR-034**: La razón social, el RUC, la dirección y los establecimientos de una empresa MUST NOT ser visibles
  para personas que no pertenecen a ella. La única excepción es la vista previa de una invitación vigente
  (FR-040). Lo que se mostrará al público llega con la publicación (R3).
- **FR-044**: El sistema MUST publicar una nueva versión del aviso de privacidad, que explique para qué se usan
  el país, la provincia y la ciudad de la persona, su pertenencia a empresas (con lo que ven las demás personas
  del equipo y quien recibe una invitación) y el RUC, y que corrija la frase "No pedimos cédula", porque el RUC
  de una persona natural la contiene. Las versiones anteriores MUST NOT editarse. Agregado el 2026-12-24.
- **FR-045**: Las cuentas nuevas MUST ver la nueva versión antes de crear la cuenta, y las existentes al
  completar su país (FR-007). En ambos casos MUST quedar constancia de la versión y la fecha, sin cambiar las
  constancias anteriores. Agregado el 2026-12-24.

**Presentación**

- **FR-035**: Las pantallas MUST poder usarse con teclado y lector de pantalla, incluidas las listas con
  búsqueda, y funcionar en teléfono y computador.
- **FR-036**: Los textos, incluidos los nombres de la segunda lista y de la identificación fiscal, MUST estar
  preparados para traducirse. El primer idioma es el español.

### Qué escenarios comprueban cada requisito

| Requisitos | Escenarios |
|---|---|
| FR-001 a FR-005 | Historia 1: 2 a 7, 11 y 15 |
| FR-006 a FR-008 | Historia 1: 1, 8, 9 y 10 |
| FR-009 a FR-016 | Historia 2: 1 a 12, 17 y 18; SC-004 |
| FR-017 a FR-024 | Historia 4: 1 a 17; casos límite de invitaciones y administradoras |
| FR-025 a FR-027 | Historia 3: 1 a 8 |
| FR-028 a FR-031 | Historia 5: 1 a 5 |
| FR-032 a FR-034 | Historia 3: 5, 7 y 8; historia 4: 2, 6, 11 a 13 y 18; SC-006, SC-011 y SC-019 |
| FR-035 y FR-036 | SC-010 |
| FR-037 y FR-038 | Historia 4: 12 a 15; SC-006 y SC-015 |
| FR-039 | Historia 4: 8 a 10; SC-014 |
| FR-040 | Historia 4: 2 y 6; SC-013 |
| FR-041 y FR-042 | Historia 2: 13 a 15; SC-012 |
| FR-043 | Historia 2: 16; historia 5: 6 |
| FR-044 y FR-045 | Historia 1: 12 a 14; SC-016 |
| FR-046 | Historia 4: 18 a 20; SC-017 |
| FR-047 | Historia 4: 4, 21 y 22; SC-018 |

### Datos personales y finalidad

| Dato | Obligatorio | Para qué se usa |
|---|---|---|
| País de la persona | Sí | Saber en qué mercado opera, y con qué moneda, zona horaria y reglas (RN-011, RN-022) |
| Provincia y ciudad de la persona | No | Proponer espacios cercanos cuando exista la búsqueda (R4) |
| Pertenencia a empresas y papel | Automático | Decidir qué empresa puede ver y cambiar cada persona |
| RUC de persona natural | Sí, si registra una empresa como persona natural | Identificar fiscalmente a quien ofrece o alquila |
| Nombre y correo ante el equipo | Automático | Que las administradoras sepan quién es cada persona; los miembros ven solo el nombre |
| Nombre de quien invita | Automático | Que quien recibe una invitación sepa quién se la envió antes de aceptarla |

| Dirección de la empresa y de cada establecimiento | Sí, al registrarlos | Ubicar la empresa y sus sedes; puede ser el domicilio de una persona, por eso se protege como dato personal (FR-033) |

No se pide la dirección de la persona. La dirección que se pide es la de la empresa y la de cada
establecimiento, y se protegen igual porque pueden ser un domicilio. Qué se muestra al público se decide en R3.
El teléfono no se muestra a nadie del equipo. Todo esto se explica en la nueva versión del aviso de privacidad
(FR-044).

### Key Entities *(include if feature involves data)*

- **País**: un mercado habilitado. Tiene código, nombre, el nombre de su segunda lista, sus zonas horarias y su
  tipo de identificación fiscal.
- **División**: provincia, departamento o estado de un país. Tiene su zona horaria propuesta.
- **Ciudad**: pertenece a una división. En Ecuador, cada cantón, con el nombre de su cabecera cantonal para
  buscarla y mostrarla.
- **Ubicación de la persona**: país obligatorio, y división y ciudad opcionales, de cada cuenta.
- **Empresa**: razón social, tipo de contribuyente, identificación fiscal única por país, país, división,
  ciudad, dirección y estado de verificación.
- **Miembro**: una persona que pertenece a una empresa, con su papel (administradora o miembro) y desde cuándo.
- **Invitación**: enlace de un solo uso de una empresa, con el papel ofrecido, quién lo creó, cuándo vence, su
  estado (pendiente, aceptada, rechazada, cancelada o vencida) y qué cuenta la aceptó.
- **Establecimiento**: sede de una empresa con nombre, país, división, ciudad, dirección, zona horaria y si
  está activo.
- **Verificación**: cada cambio de estado de una empresa, con fecha, responsable y motivo.
- **Intento limitado**: cada intento de registrar una empresa o de corregir su RUC que cuenta para los límites,
  con la cuenta y la fecha.
- **Texto legal** (de R1): se agrega una nueva versión del aviso de privacidad; las anteriores no cambian.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Elegir país, provincia y ciudad añade menos de 30 segundos al registro.
- **SC-002**: Una persona registra su empresa en menos de 3 minutos.
- **SC-003**: De 50 registros simultáneos con el mismo RUC en Ecuador, se crea exactamente una empresa.
- **SC-004**: Con un conjunto de RUC de prueba ficticios, cada uno con su tipo declarado, el sistema rechaza el
  100 % de los que tienen longitud, provincia o terminación inválidas o un tercer dígito que no corresponde al
  tipo declarado, y de los de persona natural con cédula con dígito verificador inválido (tercer dígito del 0 al
  6); acepta el 100 % de los de persona natural con cédula con tercer dígito del 0 al 6 y dígito verificador
  válido, y el 100 % de los de sociedad, entidad pública o persona extranjera sin cédula con estructura válida
  aunque no cumplan el módulo 11.
- **SC-005**: Al escribir en una lista, el 95 % de las búsquedas muestra resultados en menos de 1 segundo.
- **SC-006**: En el 100 % de las pruebas, una persona sin acceso a una empresa, a la que se le retiró o que
  salió de ella, no ve ni cambia ninguno de sus datos.
- **SC-007**: El 100 % de las cuentas creadas en R1 sigue entrando y completa su país en su siguiente acceso.
- **SC-008**: Agregar un segundo país de prueba no requiere cambiar las pantallas.
- **SC-009**: Al menos 9 de cada 10 personas de prueba registran su empresa, invitan a un compañero y
  registran un establecimiento sin ayuda.
- **SC-010**: Las pantallas no presentan incumplimientos conocidos de accesibilidad de nivel AA.
- **SC-011**: En el 100 % de las pruebas, un enlace de invitación aceptado, rechazado, cancelado o vencido no da
  acceso a nadie, y de 20 aceptaciones simultáneas del mismo enlace solo una tiene efecto.
- **SC-012**: En el 100 % de las pruebas, el sexto intento de registrar una empresa o de corregir el RUC en 24
  horas se rechaza sin revelar si el RUC está registrado, y los errores de formato no consumen intentos.
- **SC-013**: En el 100 % de las pruebas, la vista previa de una invitación vigente muestra exactamente razón
  social, papel ofrecido y nombre de quien invita, y la de un enlace no vigente no muestra ningún dato.
- **SC-014**: En el 100 % de las pruebas, ningún miembro ve correos del equipo y nadie ve teléfonos.
- **SC-015**: De 20 pruebas en las que las únicas administradoras intentan a la vez retirarse, salir o cambiarse
  el papel, en el 100 % queda al menos una administradora.
- **SC-016**: El 100 % de las cuentas nuevas y de las cuentas de R1 que completan su país tiene constancia de la
  nueva versión del aviso de privacidad, y el texto de la versión anterior no cambia.
- **SC-017**: De 20 pruebas en las que se crea una invitación mientras se retira el acceso a su creadora, se le
  cambia el papel o ella sale, en el 100 % no queda ninguna invitación pendiente de alguien que ya no administra;
  y en el 100 % de las pruebas, una persona retirada que abre un enlace que ella creó no ve datos ni recupera el
  acceso.
- **SC-018**: En el 100 % de las pruebas del recorrido completo (abrir el enlace sin sesión, recargar, crear la
  cuenta o iniciar sesión, completar el país y aceptar), la persona vuelve a la invitación sin abrir el enlace
  otra vez; y después de aceptar, rechazar, cerrar sesión o abrir un enlace no válido, el navegador ya no
  conserva el enlace, que nunca aparece en la barra de direcciones, en un almacenamiento permanente ni en los
  registros.
- **SC-019**: En el 100 % de las comprobaciones sobre una copia de los datos, la dirección de las empresas y de
  los establecimientos no es legible, igual que la razón social y el RUC.

## Assumptions

- **Divisiones de Ecuador**: se usan las 24 provincias y, como ciudades, los cantones de la división
  político-administrativa oficial. Aceptado el 2026-12-24. Como la lista se llama "Ciudad" y muchas personas
  conocen su ciudad por el nombre de la cabecera cantonal (Puyo, Macas, Sangolquí, Puerto Ayora), cada cantón lleva
  también el nombre de su cabecera, tomado del mismo archivo oficial, y se puede buscar por él. Lo que se guarda
  sigue siendo el cantón. Agregado el 2026-12-24.
- **Ubicación de los establecimientos**: "ubicación" significa país, provincia y ciudad, como dice
  `ROADMAP.md`. La geolocalización que menciona RF-O-003 queda pendiente para R3. Aceptado el 2026-12-24.
- **RUC de persona natural**: se acepta para registrar una empresa, porque muchos propietarios pequeños
  facturan así. Aceptado el 2026-12-24.
- **Tercer dígito 6 en cédulas**: hay indicios de cédulas reales con 6, pero no se encontró una fuente oficial que
  lo confirme. Se acepta siempre que el dígito verificador sea válido, y queda pendiente de confirmar con el
  Registro Civil antes de aceptar usuarios reales. Decidido el 2026-12-24.
- **Personas naturales extranjeras sin cédula**: el SRI les genera el RUC con la misma lógica que a las
  sociedades [1], así que no se les exige dígito verificador. Como su número no se distingue por la estructura,
  la persona declara el tipo de contribuyente (FR-011).
- **Validación en línea con el SRI**: el SRI recomienda verificar el RUC con su consulta pública o con servicios
  de intercambio por convenio [1]. En R2 no se consulta al SRI; las comprobaciones son solo de estructura.
- **RUC ya registrado**: si otra persona ya registró el RUC, el sistema lo informa y sugiere pedir una
  invitación a la administradora de esa empresa. Resolver una suplantación llega con la revisión de documentos
  de R3.
- **Corrección de los datos fiscales**: las administradoras pueden corregir todos los datos, también la
  identificación fiscal, con las mismas reglas de unicidad y validación.
- **Cuentas existentes**: se les pide el país al entrar; no se les asigna Ecuador automáticamente.
- **"Al día"**: los límites de FR-041 y FR-042 cuentan los intentos de las últimas 24 horas, no por día de
  calendario, para no depender de la zona horaria.
- **Nueva versión del aviso**: es un borrador, como la versión anterior, hasta la revisión legal profesional. Se
  muestra y se deja constancia de que se informó; no se pide aceptarla, igual que en R1.
- **Empresa pendiente**: podrá alquilar en R4, pero no publicar en R3 hasta estar verificada.
- **Fuera de alcance**: publicar espacios y quién publica (R3), revisión de documentos y quién verifica (R3),
  geolocalización (R3), reservar a nombre de la empresa (R4, CU-O-013), evaluar, aprobar y suspender proveedores
  (CU-T-013, CU-T-014), condiciones comerciales (CU-T-015), cuentas internas (CU-O-002), avisos por correo (R5),
  eliminar empresas y transferir establecimientos entre empresas.
- **Dependencias**: R1 (cuentas, sesiones, "Mi cuenta", límite por origen y registro de actividad).

## Referencias

[1] Servicio de Rentas Internas (SRI), "Comunicado Registro Único de Contribuyentes - RUC", mensaje del SRI a
las entidades con convenio de intercambio de información, 20 de octubre de 2021. Aclara el oficio
SRI-NAC-SGD-2020-0092-O del 6 de julio de 2020. Copia publicada por el Ministerio de Telecomunicaciones y de la
Sociedad de la Información (MINTEL) en la plataforma Gob.EC, incidencia 32 de `gobec_forms`:
<https://minka.gob.ec/mintel/ge/rutr/gobec_forms/-/issues/32> (adjunto `comunicado_cambio_generacion_RUC.pdf`).
Consultado el 2026-12-24.
