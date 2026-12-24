# Feature Specification: Organizaciones y ubicación

**Feature Branch**: `002-organizations-locations`

**Created**: 2026-12-24

**Status**: Draft

**Input**: Hoja de ruta: `ROADMAP.md` → entrada **R2** y sección "Empresas y ubicación (R2)". "Al crear la
cuenta, la persona elige su país (obligatorio) y puede elegir su provincia y su ciudad (opcionales). La cuenta
siempre es de una persona; al terminar el registro elige 'para mí' o 'para mi empresa', o registra la empresa
después. La empresa tiene razón social, identificación fiscal única por país, ubicación y dirección; invita a
compañeros y les retira el acceso, y registra sus establecimientos con dirección, ubicación y zona horaria. Se
empieza solo con Ecuador."

**Trazabilidad**: CU-O-003 · RF-O-003 · HU-O-003 · CU-O-004 y RF-O-004 (solo verificación básica) · RN-010 ·
RN-011 · RN-014 · RN-021 · RN-022 · RNF-001, 002, 004, 008, 009, 010, 011, 014, 016, 019 y 020

## User Scenarios & Testing *(mandatory)*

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
2. **Given** un visitante que eligió Ecuador, **When** abre la segunda lista, **Then** esta se llama
   "Provincia" y muestra solo las provincias de Ecuador.
3. **Given** un visitante que eligió una provincia, **When** abre la lista de ciudades, **Then** solo aparecen
   las ciudades de esa provincia, y puede escribir parte del nombre para filtrarlas, sin importar tildes ni
   mayúsculas ("quito", "Quitó" y "QUI" encuentran Quito).
4. **Given** un visitante que ya eligió provincia y ciudad, **When** cambia de provincia, **Then** la ciudad se
   vacía; y si cambia de país, se vacían la provincia y la ciudad.
5. **Given** un visitante que solo elige el país, **When** envía el formulario completo, **Then** la cuenta se
   crea sin provincia ni ciudad.
6. **Given** una cuenta creada antes de este módulo, sin país, **When** la persona inicia sesión, **Then** se le
   pide su país (y, opcionalmente, provincia y ciudad) antes de usar cualquier otra página privada.
7. **Given** una sesión abierta, **When** la persona abre "Mi cuenta", **Then** ve su país, provincia y ciudad, y
   puede corregirlos con las mismas reglas.

---

### User Story 2 - Registrar mi empresa (Priority: P1)

Como propietario de espacios, quiero registrar mi empresa con sus datos fiscales y su dirección, para ofrecer
espacios en nombre de ella (HU-O-003).

**Why this priority**: es el núcleo de CU-O-003; sin empresa no hay a quién asociar los establecimientos ni,
en R3, los espacios publicados.

**Independent Test**: al terminar el registro elegir "para mi empresa", registrar una empresa con un RUC
válido y comprobar que la persona aparece como administradora de esa empresa.

**Acceptance Scenarios**:

1. **Given** una persona que acaba de crear su cuenta, **When** llega al final del registro, **Then** se le
   pregunta si usará la plataforma "para mí" o "para mi empresa".
2. **Given** una persona que elige "para mí", **When** continúa, **Then** llega a "Mi cuenta" y más adelante
   puede registrar una empresa desde allí.
3. **Given** una persona que elige "para mi empresa" o abre "Registrar empresa", **When** completa razón
   social, país, identificación fiscal, provincia, ciudad y dirección, **Then** se crea la empresa y la persona
   queda como su administradora.
4. **Given** el país Ecuador, **When** la persona llena la identificación fiscal, **Then** el campo se llama
   "RUC" y el sistema rechaza, explicando el motivo, un número que no tenga 13 dígitos o cuyo dígito
   verificador no sea válido.
5. **Given** que ya existe una empresa con el RUC 1790012345001 en Ecuador, **When** otra persona intenta
   registrar ese mismo RUC, **Then** el registro se rechaza y se le explica qué puede hacer.
6. **Given** una persona que deja de completar el registro de la empresa, **When** vuelve más tarde, **Then** su
   cuenta sigue funcionando y puede registrar la empresa desde "Mi cuenta".
7. **Given** una empresa recién registrada, **When** su administradora la consulta, **Then** ve el estado de
   verificación de la empresa.

---

### User Story 3 - Registrar los establecimientos de la empresa (Priority: P2)

Como administradora de una empresa, quiero registrar sus establecimientos con su dirección, ubicación y zona
horaria, para ofrecer espacios en varias ubicaciones (HU-O-003).

**Why this priority**: R3 publica cada espacio dentro de un establecimiento; necesita que la empresa exista.

**Independent Test**: registrar dos establecimientos de una misma empresa, uno en Quito y otro en Puerto Ayora,
y comprobar que cada uno muestra su propia zona horaria.

**Acceptance Scenarios**:

1. **Given** una empresa registrada, **When** su administradora completa nombre, país, provincia, ciudad,
   dirección y zona horaria del establecimiento, **Then** el establecimiento queda registrado en esa empresa.
2. **Given** un establecimiento en una provincia con una sola zona horaria, **When** se elige la provincia,
   **Then** la zona horaria se propone sola y se puede revisar antes de guardar.
3. **Given** un establecimiento en Galápagos, **When** se elige esa provincia, **Then** se propone la zona horaria
   de Galápagos, distinta de la del Ecuador continental.
4. **Given** un establecimiento registrado, **When** la administradora corrige sus datos o lo desactiva, **Then**
   el cambio se guarda y queda constancia de quién lo hizo y cuándo.
5. **Given** una persona que no pertenece a la empresa, **When** intenta ver o cambiar sus establecimientos,
   **Then** se le niega el acceso.

---

### User Story 4 - Invitar a mi equipo y retirar accesos (Priority: P2)

Como administradora de una empresa, quiero invitar a mis compañeros, cada uno con su propia cuenta, y retirarles
el acceso cuando dejen la empresa, para trabajar en equipo sin compartir contraseñas.

**Why this priority**: es lo que hace de la empresa algo distinto de una cuenta personal; sin esto, varias
personas compartirían una sola contraseña.

**Independent Test**: invitar a una segunda persona, comprobar que ve la empresa, retirarle el acceso y
comprobar que ya no la ve.

**Acceptance Scenarios**:

1. **Given** una administradora, **When** invita a un compañero, **Then** la invitación queda pendiente
   [NEEDS CLARIFICATION: ¿cómo recibe la persona la invitación antes de que existan los correos (R5) y qué
   ocurre si aún no tiene cuenta?].
2. **Given** una invitación pendiente, **When** la persona invitada la acepta con su propia cuenta, **Then**
   pasa a pertenecer a la empresa; si la rechaza, no pertenece.
3. **Given** un miembro de la empresa, **When** la administradora le retira el acceso, **Then** desde su
   siguiente acción ya no puede ver ni cambiar nada de esa empresa, y su cuenta personal sigue funcionando.
4. **Given** una persona que pertenece a dos empresas, **When** entra, **Then** puede elegir en cuál trabajar y
   solo ve los datos de la empresa elegida.
5. **Given** una empresa con una sola administradora, **When** se intenta retirar su acceso o ella intenta
   salir, **Then** el sistema no lo permite hasta que haya otra administradora.
6. **Given** un miembro de la empresa, **When** intenta hacer algo reservado a quien administra, **Then** se le
   niega [NEEDS CLARIFICATION: ¿qué puede hacer un miembro que no administra y puede haber varias
   administradoras?].

---

### User Story 5 - Verificación básica de la empresa (Priority: P3)

Como plataforma, quiero que cada empresa tenga un estado de verificación, para que, cuando la política lo exija,
solo las empresas verificadas puedan publicar ofertas (RN-010, RF-O-004).

**Why this priority**: R3 la necesitará para decidir quién publica; en R2 basta con dejar el estado y su
historial listos.

**Independent Test**: registrar una empresa, comprobar su estado inicial, pasarla por la verificación y
comprobar que el resultado y su motivo quedan registrados.

**Acceptance Scenarios**:

1. **Given** una empresa recién registrada, **When** se consulta su estado, **Then** aparece como "pendiente de
   verificación".
2. **Given** una empresa pendiente, **When** se realiza la verificación básica [NEEDS CLARIFICATION: ¿en qué
   consiste la verificación básica de R2 y quién la hace, si aún no existen cuentas internas (CU-O-002)?],
   **Then** la empresa queda "verificada" o "rechazada", con fecha, responsable y motivo.
3. **Given** una empresa rechazada, **When** su administradora la consulta, **Then** ve el motivo.

### Edge Cases

- Dos personas registran el mismo RUC al mismo tiempo: solo se crea una empresa.
- La persona pulsa "Registrar empresa" dos veces seguidas: no se crean empresas repetidas.
- El RUC se escribe con espacios o guiones ("1790012345-001"): se compara sin ellos.
- La misma identificación fiscal en dos países distintos: se permite, porque la unicidad es por país.
- La persona escribe en el buscador una ciudad que no existe en la provincia elegida: la lista dice que no hay
  resultados y no se acepta un valor escrito a mano.
- Un país, provincia o ciudad deja de estar disponible: las cuentas, empresas y establecimientos que ya lo usan
  lo conservan y siguen funcionando.
- Alguien intenta registrar una empresa en un país que aún no está habilitado: el país no aparece en la lista y,
  si se envía igual, se rechaza (RN-022).
- Una persona invitada a una empresa a la que ya pertenece: el sistema lo indica y no duplica la pertenencia.
- Se retira el acceso a una persona mientras tiene la página de la empresa abierta: su siguiente acción se
  rechaza.
- Dos administradoras corrigen los datos de la empresa a la vez: la segunda recibe un aviso de que los datos
  cambiaron y no los sobrescribe sin saberlo.
- El RUC de una persona natural contiene su cédula: se protege como dato personal.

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
  anterior.
- **FR-005**: El sistema MUST aceptar solo valores de las listas; no se escriben países, provincias ni ciudades
  a mano.

**Ubicación de la persona**

- **FR-006**: Al crear la cuenta, la persona MUST elegir su país. La provincia y la ciudad son opcionales; la
  ciudad solo puede elegirse después de la provincia.
- **FR-007**: Una cuenta sin país MUST completarlo al iniciar sesión, antes de usar cualquier otra página
  privada. Su sesión, sus datos y sus consentimientos se conservan.
- **FR-008**: La persona MUST poder ver y corregir su país, provincia y ciudad en "Mi cuenta".

**Empresa**

- **FR-009**: Al terminar el registro, el sistema MUST preguntar si la cuenta se usará "para mí" o "para mi
  empresa". Elegir "para mí" no impide registrar una empresa después.
- **FR-010**: La cuenta MUST seguir siendo siempre de una persona. Una empresa no inicia sesión: lo hacen las
  personas que pertenecen a ella.
- **FR-011**: Para registrar una empresa MUST pedirse razón social, país, identificación fiscal, provincia,
  ciudad y dirección. Todos son obligatorios.
- **FR-012**: La identificación fiscal MUST validarse según el país. En Ecuador se llama RUC: 13 dígitos con
  dígito verificador válido.
- **FR-013**: La identificación fiscal MUST ser única dentro de cada país, sin distinguir espacios ni guiones,
  incluso ante registros simultáneos.
- **FR-014**: Quien registra la empresa MUST quedar como su administradora.
- **FR-015**: La administradora MUST poder ver y corregir los datos de la empresa, con las mismas reglas que al
  registrarla.
- **FR-016**: Una misma empresa MUST poder ofrecer y alquilar espacios; el sistema no la clasifica como una u
  otra cosa.

**Equipo**

- **FR-017**: La administradora MUST poder invitar a otras personas a la empresa. Cada una entra con su propia
  cuenta.
- **FR-018**: La persona invitada MUST aceptar la invitación para pertenecer a la empresa, y puede rechazarla.
- **FR-019**: La administradora MUST poder cancelar invitaciones pendientes y retirar el acceso a cualquier
  miembro. El retiro tiene efecto inmediato y no afecta a la cuenta personal de esa persona.
- **FR-020**: Una empresa MUST tener siempre al menos una administradora.
- **FR-021**: Una persona MUST poder pertenecer a varias empresas y elegir con cuál trabaja. Solo ve los datos
  de las empresas a las que pertenece (RNF-020).
- **FR-022**: Lo que puede hacer cada miembro MUST depender de su papel en la empresa, y verificarse en el
  servidor aunque la pantalla ya lo haya impedido.

**Establecimientos**

- **FR-023**: La administradora MUST poder registrar establecimientos de la empresa con nombre, país,
  provincia, ciudad, dirección y zona horaria. Todos son obligatorios.
- **FR-024**: La zona horaria MUST elegirse entre las del país, y el sistema MUST proponer la que corresponde a
  la provincia elegida.
- **FR-025**: La administradora MUST poder corregir y desactivar establecimientos. Un establecimiento
  desactivado no se borra (RN-013).

**Verificación**

- **FR-026**: Toda empresa MUST tener un estado de verificación: pendiente, verificada o rechazada. Al
  registrarse, queda pendiente.
- **FR-027**: Cada cambio de estado MUST guardar fecha, responsable y motivo, sin sobrescribir los anteriores.
- **FR-028**: La administradora MUST poder ver el estado de su empresa y, si fue rechazada, el motivo.

**Privacidad y registro**

- **FR-029**: El sistema MUST registrar el registro y la corrección de empresas y establecimientos, las
  invitaciones, aceptaciones, rechazos y retiros de acceso, y los cambios de verificación, con responsable,
  fecha y motivo, sin datos personales legibles (RN-014).
- **FR-030**: El RUC de una persona natural MUST protegerse como dato personal, igual que el nombre y el correo
  (RN-021).
- **FR-031**: La razón social, el RUC, la dirección y los establecimientos de una empresa MUST NOT ser visibles
  para personas que no pertenecen a ella. Lo que se mostrará al público llega con la publicación (R3).

**Presentación**

- **FR-032**: Las pantallas MUST poder usarse con teclado y lector de pantalla, incluidas las listas con
  búsqueda, y funcionar en teléfono y computador.
- **FR-033**: Los textos, incluidos los nombres de la segunda lista y de la identificación fiscal, MUST estar
  preparados para traducirse. El primer idioma es el español.

### Datos personales y finalidad

| Dato | Obligatorio | Para qué se usa |
|---|---|---|
| País de la persona | Sí | Saber en qué mercado opera, y con qué moneda, zona horaria y reglas (RN-011, RN-022) |
| Provincia y ciudad de la persona | No | Proponer espacios cercanos cuando exista la búsqueda (R4) |
| Pertenencia a empresas y papel | Automático | Decidir qué empresa puede ver y cambiar cada persona |
| RUC de persona natural | Sí, si registra una empresa como persona natural | Identificar fiscalmente a quien ofrece o alquila |

No se pide la dirección de la persona. La dirección que se pide es la de la empresa y la de cada
establecimiento.

### Key Entities *(include if feature involves data)*

- **País**: un mercado habilitado. Tiene código, nombre, el nombre de su segunda lista, sus zonas horarias y su
  tipo de identificación fiscal.
- **División**: provincia, departamento o estado de un país.
- **Ciudad**: pertenece a una división.
- **Ubicación de la persona**: país obligatorio, y división y ciudad opcionales, de cada cuenta.
- **Empresa**: razón social, identificación fiscal única por país, país, división, ciudad, dirección y estado de
  verificación.
- **Miembro**: una persona que pertenece a una empresa, con su papel (al menos, administradora) y desde cuándo.
- **Invitación**: a quién se invitó, a qué empresa, quién lo hizo, cuándo y en qué estado está.
- **Establecimiento**: sede de una empresa con nombre, país, división, ciudad, dirección, zona horaria y si
  está activo.
- **Verificación**: cada cambio de estado de una empresa, con fecha, responsable y motivo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Elegir país, provincia y ciudad añade menos de 30 segundos al registro.
- **SC-002**: Una persona registra su empresa en menos de 3 minutos.
- **SC-003**: De 50 registros simultáneos con el mismo RUC en Ecuador, se crea exactamente una empresa.
- **SC-004**: El 100 % de los RUC con dígito verificador inválido de un conjunto de prueba se rechaza, y el
  100 % de los válidos se acepta.
- **SC-005**: Al escribir en una lista, el 95 % de las búsquedas muestra resultados en menos de 1 segundo.
- **SC-006**: En el 100 % de las pruebas, una persona sin acceso a una empresa, o a la que se le retiró, no ve
  ni cambia ninguno de sus datos.
- **SC-007**: El 100 % de las cuentas creadas en R1 sigue entrando y completa su país en su siguiente acceso.
- **SC-008**: Agregar un segundo país de prueba no requiere cambiar las pantallas.
- **SC-009**: Al menos 9 de cada 10 personas de prueba registran su empresa y un establecimiento sin ayuda.
- **SC-010**: Las pantallas no presentan incumplimientos conocidos de accesibilidad de nivel AA.

## Assumptions

- **Divisiones de Ecuador**: se usan las 24 provincias y, como ciudades, los cantones de la división
  político-administrativa oficial. A confirmar en `/speckit-clarify`.
- **Ubicación de los establecimientos**: "ubicación" significa país, provincia y ciudad, como dice
  `ROADMAP.md`. RF-O-003 menciona geolocalización; marcar el punto en un mapa queda fuera de R2. A confirmar en
  `/speckit-clarify`.
- **RUC de persona natural**: se acepta para registrar una empresa, porque muchos propietarios pequeños
  facturan así. A confirmar.
- **RUC ya registrado**: si otra persona ya registró el RUC, el sistema lo informa y sugiere pedir una
  invitación a la administradora de esa empresa. Resolver una suplantación queda fuera de R2.
- **Corrección de los datos fiscales**: la administradora puede corregir todos los datos, también la
  identificación fiscal, con las mismas reglas de unicidad y validación.
- **Cuentas existentes**: se les pide el país al entrar; no se les asigna Ecuador automáticamente.
- **Una misma empresa ofrece y alquila**: en R2 no hay diferencia; reservar a nombre de la empresa llega en R4
  (CU-O-013).
- **Fuera de alcance**: publicar espacios (R3), reservar a nombre de la empresa (R4), evaluar, aprobar y
  suspender proveedores (CU-T-013, CU-T-014), condiciones comerciales (CU-T-015), cuentas internas (CU-O-002),
  avisos por correo (R5), eliminar empresas y transferir establecimientos entre empresas.
- **Dependencias**: R1 (cuentas, sesiones, "Mi cuenta" y registro de actividad).
