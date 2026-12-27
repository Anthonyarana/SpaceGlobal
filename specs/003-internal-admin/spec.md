# Feature Specification: Administración interna y aprobación de negocios

**Feature Branch**: `003-internal-admin`

**Created**: 2026-12-25

**Status**: Aprobada por Anthony Arana el 2026-12-25, con plan.md y tasks.md

**Input**: Hoja de ruta: `ROADMAP.md` → entrada **R2B**. "Manejo de roles y permisos en la base de datos, un
administrador general que administre las cuentas internas, un panel para ver qué hace cada uno, y la aprobación de los
negocios por una cuenta interna de SpaceGlobal con una pantalla sencilla, antes de empezar el catálogo."

**Trazabilidad**: CU-O-002, RF-O-002, HU-O-002 · CU-O-004, RF-O-004, HU-O-004 (documentos y verificación) · CU-T-014,
RF-T-014, HU-T-014 · RN-010, RN-014, RN-021 · RNF-001, 002, 004, 008, 010, 011, 014, 016, 019 y 020

## Clarifications

### Session 2026-12-25

- Q: ¿Quién maneja las cuentas internas? → A: Un administrador general. En el documento de arquitectura es RO-14,
  "Administrador de usuarios".
- Q: ¿Qué usuarios internos hay al inicio? → A: Tres roles: administrador general, agente de incorporación (RO-09) y
  gerente de proveedores (RT-06). Los demás se agregan con el módulo que los necesite.
- Q: ¿Quién aprueba los negocios? → A: Una cuenta interna de SpaceGlobal, con una pantalla sencilla.
- Q: ¿Va antes del catálogo? → A: Sí. Sin negocios verificados nadie puede publicar (RN-010).
- Q: ¿Quién maneja el equipo de cada negocio? → A: Quien administra ese negocio, como en R2. El administrador general no
  interviene.
- Q: ¿Qué documentos se piden a un negocio? → A: Los de la tabla de FR-015.
- Q: ¿El administrador general puede buscar y bloquear cuentas de clientes y propietarios? → A: Sí, solo por el correo
  exacto, con un motivo y dejando registro.
- Q: ¿Se borran las cuentas? → A: No. Se les revoca el acceso y se conservan con su historial.
- Q: ¿Segundo código al entrar? → A: Se deja para el módulo de correos (R5). Será obligatorio para las cuentas internas
  antes de aceptar usuarios reales.
- Q: ¿Qué puede hacer una cuenta interna en "Mi cuenta"? → A: Ver sus datos y cambiar su contraseña, además de entrar y
  salir. Nombre y correo los fija el administrador general. Corregir datos, cambiar el correo, la ubicación y los
  consentimientos son operaciones de clientes (FR-006).
- Q: Si se pierde el enlace del primer administrador antes de activarlo, ¿qué hace el comando al repetirlo? → A: Con el
  mismo correo, genera un enlace nuevo que anula el anterior. Con otro correo, se niega mientras haya uno sin activar.
- Q: ¿Qué pasa después de elegir la contraseña? → A: Se va a "Entrar". El enlace no abre sesiones.
- Q: ¿Qué datos muestra un enlace vigente? → A: Solo el nombre y el correo de la cuenta. Uno que no sirve, ninguno.
- Q: ¿El administrador general puede crear roles y elegir sus permisos? → A: Sí, después de la fase 3. Los permisos son sobre
  acciones, no sobre tablas, y su lista la define el código. Agregado el 2026-12-26.
- Q: ¿Qué se ve al entrar al panel? → A: Un resumen con las cuentas internas activas y los negocios por revisar. Agregado el
  2026-12-26.
- Q: ¿Qué muestra el panel mientras no existan sus pantallas? → A: Las secciones que permite el rol, marcadas
  "Disponible pronto", además de cambiar la contraseña y salir.

### Session 2026-12-26 (fase 3)

- Q: ¿Qué motivos hay para desactivar una cuenta interna? → A: Ya no trabaja aquí, cambio de funciones, sospecha de uso
  indebido y cuenta creada por error.
- Q: Al generar un enlace nuevo, ¿la contraseña anterior sigue sirviendo hasta usarlo? → A: No, deja de servir en ese
  momento.
- Q: ¿Y si el único administrador general olvida su contraseña? → A: El comando del servidor, con la opción de recuperar,
  le genera un enlace.
- Q: ¿Cómo vuelve a entrar una cuenta reactivada? → A: Con su misma contraseña y sus roles.

### Session 2026-12-26 (fase 3B)

- Q: ¿Qué muestra el resumen sobre las cuentas internas activas (FR-038) y quién lo ve? → A: Solo la cantidad, y solo
  quien administra cuentas.

### Session 2026-12-26 (fase 4)

- Q: Si se rechaza un negocio, ¿qué debe subir el dueño antes de volver a enviar? → A: Al menos un documento nuevo.
- Q: Si cambia el tipo de contribuyente sin cambiar el RUC y los documentos ya se enviaron, ¿qué pasa? → A: Vuelve a
  Pendiente, porque los documentos exigidos pueden ser otros.
- Q: ¿Cuántas cargas de documentos se permiten por cuenta en 24 horas? → A: 30, contando las rechazadas.

### Session 2026-12-26 (fase 5)

- Q: Si un negocio cambia su RUC o su tipo de contribuyente mientras está suspendido, ¿qué pasa? → A: Sigue suspendido;
  al reactivarlo pasa a Pendiente y debe enviar otra vez sus documentos. Si no cambió nada, vuelve a Verificado.

### Session 2026-12-26 (fase 6)

- Q: ¿Qué motivos hay para bloquear una cuenta de cliente o propietario? → A: Sospecha de fraude o suplantación,
  incumplimiento de los términos, sospecha de que otra persona usa la cuenta, y la persona pidió bloquearla.

## User Scenarios & Testing *(mandatory)*

Todos los datos de los ejemplos son ficticios.

### User Story 1 - Entrar al panel según mi rol (Priority: P1)

Como persona que trabaja en SpaceGlobal, quiero entrar a un panel interno que muestre solo lo que mi rol permite, para
hacer mi trabajo sin ver lo que no me corresponde.

**Why this priority**: sin cuentas internas ni permisos no existe ninguna de las demás historias.

**Independent Test**: crear el primer administrador general, entrar al panel y comprobar que una cuenta de cliente no
puede abrirlo.

**Acceptance Scenarios**:

1. **Given** un sistema sin administrador general, **When** quien opera el servidor crea el primero, **Then** esa
   persona activa su cuenta, elige su contraseña y entra al panel.
2. **Given** un administrador general activo, **When** se intenta crear otro "primero" desde el servidor, **Then** se
   rechaza y se indica que los demás se crean desde el panel.
3. **Given** una cuenta de cliente o de propietario, **When** abre una dirección del panel, **Then** recibe la misma
   respuesta que si la página no existiera.
4. **Given** una persona con el rol de agente, **When** entra al panel, **Then** ve los negocios por revisar y no ve las
   cuentas internas.
5. **Given** una persona con dos roles, **When** entra al panel, **Then** ve lo que permiten los dos.
6. **Given** la página pública de registro, **When** alguien crea una cuenta, **Then** nunca obtiene un rol interno.

---

### User Story 2 - Administrar las cuentas internas (Priority: P1)

Como administrador general, quiero crear cuentas internas y dar o quitar roles, para restringir el acceso de cada
empleado (HU-O-002).

**Why this priority**: es lo que permite que haya alguien que revise y apruebe negocios.

**Independent Test**: crear una cuenta interna con el rol de agente, activarla, quitarle el rol y comprobar que pierde
el acceso de inmediato.

**Acceptance Scenarios**:

1. **Given** un administrador general, **When** crea una cuenta interna con nombre, correo y al menos un rol, **Then**
   recibe un enlace de activación de un solo uso que vence a las 48 horas y se muestra una sola vez.
2. **Given** un enlace de activación vigente, **When** la persona lo abre, **Then** elige su contraseña y su cuenta queda
   activa. Nadie más conoce esa contraseña.
3. **Given** un enlace usado, vencido o reemplazado, **When** alguien lo abre, **Then** no muestra ningún dato.
4. **Given** una persona interna con la sesión abierta, **When** se le quita un rol o se desactiva su cuenta, **Then**
   el cambio rige desde su siguiente acción.
5. **Given** un solo administrador general activo, **When** se intenta quitarle el rol o desactivarlo, **Then** se
   rechaza, también si dos administradores lo intentan entre sí a la vez.
6. **Given** un administrador general, **When** intenta cambiar sus propios roles o desactivarse, **Then** se rechaza:
   debe hacerlo otro.
7. **Given** una persona interna que olvidó su contraseña, **When** el administrador general le genera un enlace nuevo,
   **Then** se cierran sus sesiones y el enlace anterior deja de servir.
8. **Given** un correo que ya tiene cuenta, **When** se intenta crear con él una cuenta interna, **Then** se rechaza y se
   explica que la cuenta de trabajo usa otro correo.

---

### User Story 3 - Enviar los documentos de mi negocio (Priority: P1)

Como propietario, quiero enviar los documentos de mi negocio y ver su estado, para que me autoricen a publicar.

**Why this priority**: es la entrada de la revisión, y deja lista la subida de archivos para las fotos del catálogo.

**Independent Test**: como administradora de un negocio, enviar los documentos, ver "En revisión" y comprobar que un
miembro no puede verlos.

**Acceptance Scenarios**:

1. **Given** un negocio pendiente, **When** quien lo administra abre "Verificación", **Then** ve qué documentos faltan
   según su tipo de contribuyente y para qué se usarán.
2. **Given** los documentos exigidos cargados, **When** los envía, **Then** el negocio queda "En revisión" y ya no puede
   cambiarlos hasta que haya respuesta.
3. **Given** un archivo de otro tipo, dañado o más grande que lo permitido, **When** lo elige, **Then** se rechaza y se
   dice por qué, aunque tenga un nombre o una extensión válidos.
4. **Given** un documento observado, **When** quien administra entra, **Then** ve cuál y el motivo, y puede reemplazar
   solo ese.
5. **Given** un miembro del negocio, **When** abre "Verificación", **Then** ve el estado, sin documentos ni motivos.
6. **Given** un negocio verificado, **When** corrige su RUC, **Then** vuelve a "pendiente" y debe enviar de nuevo sus
   documentos (R2, FR-043).

---

### User Story 4 - Revisar y decidir sobre un negocio (Priority: P1)

Como agente de incorporación, quiero verificar los documentos (HU-O-004), y como gerente de proveedores, quiero aprobar
o suspender participantes (HU-T-014), para que en la plataforma solo publiquen negocios que cumplen.

**Why this priority**: cumple RN-010 y habilita el catálogo.

**Independent Test**: con un negocio en revisión, el agente acepta los documentos, el gerente aprueba, y el propietario
ve "Verificado".

**Acceptance Scenarios**:

1. **Given** negocios en revisión, **When** el agente abre la lista, **Then** los ve del más antiguo al más reciente.
2. **Given** un negocio en revisión, **When** el agente lo abre, **Then** ve sus datos y documentos, y queda registrado
   quién los vio y cuándo.
3. **Given** un documento, **When** el agente lo observa, **Then** debe escribir un motivo; al terminar, el negocio
   vuelve al propietario como "Con observaciones".
4. **Given** todos los documentos aceptados, **When** el agente termina, **Then** el negocio pasa a "Por decidir" y lo ve
   el gerente.
5. **Given** un negocio por decidir, **When** el gerente lo aprueba, **Then** queda "Verificado"; si lo rechaza, debe
   escribir un motivo.
6. **Given** un negocio verificado, **When** el gerente lo suspende con un motivo, **Then** deja de poder publicar de
   inmediato; puede reactivarlo, también con un motivo.
7. **Given** un agente sin el rol de gerente, **When** intenta aprobar, **Then** se rechaza aunque use la dirección
   directa.
8. **Given** dos personas que deciden sobre el mismo negocio a la vez, **When** ambas guardan, **Then** solo vale la
   primera y la segunda ve el estado actual.
9. **Given** un negocio "Por decidir", **When** el propietario corrige el RUC antes de la decisión, **Then** la decisión
   se rechaza porque los datos cambiaron.

---

### User Story 5 - Ver quién hizo cada cambio (Priority: P2)

Como administrador general, quiero ver el historial de acciones internas, para saber qué hizo cada persona.

**Why this priority**: cumple RN-014 y RN-021. Lo registrado existe desde las historias anteriores; esta lo muestra.

**Independent Test**: hacer tres acciones con dos cuentas internas y encontrarlas filtrando por persona.

**Acceptance Scenarios**:

1. **Given** acciones registradas, **When** el administrador general abre el historial, **Then** ve persona, acción,
   fecha y motivo, de la más reciente a la más antigua, y puede filtrar por cargo, persona, acción
   y fechas.
2. **Given** el historial, **When** alguien intenta cambiarlo o borrarlo, **Then** no existe esa posibilidad.
3. **Given** el historial, **When** se muestra, **Then** no contiene contraseñas, enlaces ni el contenido de los
   documentos.
4. **Given** negocios en varias ciudades, **When** el administrador general elige país, provincia y ciudad, **Then** ve
   solo lo que se hizo con los negocios de ese lugar, y cada registro dice dónde está el negocio.
5. **Given** una persona que cambió de cargo, **When** se filtra por su cargo anterior, **Then** aparece solo lo que hizo
   mientras lo tuvo.

### User Story 6 - Bloquear una cuenta de cliente o propietario (Priority: P2)

Como administrador general, quiero bloquear y desbloquear la cuenta de una persona, para detener un mal uso sin borrar
sus datos.

**Why this priority**: protege la plataforma, pero ninguna otra historia depende de ella.

**Independent Test**: buscar una cuenta por su correo, bloquearla y comprobar que su sesión deja de servir; desbloquearla
y volver a entrar.

**Acceptance Scenarios**:

1. **Given** el correo exacto de una cuenta, **When** el administrador general la busca, **Then** ve su nombre, estado,
   fecha de creación y cuántos negocios tiene. No hay lista general ni búsqueda por parte del correo.
2. **Given** un correo sin cuenta, **When** lo busca, **Then** se le dice que no hay resultados. Toda búsqueda queda
   registrada.
3. **Given** una cuenta activa, **When** la bloquea eligiendo un motivo, **Then** se cierran sus sesiones y no puede
   volver a entrar.
4. **Given** una cuenta bloqueada, **When** la persona entra con su contraseña correcta, **Then** se le dice que su
   cuenta está bloqueada; con una incorrecta, ve el mismo mensaje de siempre.
5. **Given** una cuenta bloqueada, **When** se desbloquea, **Then** la persona vuelve a entrar con su misma contraseña y
   conserva sus datos.
6. **Given** el propietario de un negocio verificado, **When** se bloquea su cuenta, **Then** el negocio no cambia de
   estado: suspenderlo lo decide el gerente de proveedores.

### User Story 7 - Crear roles y elegir sus permisos (Priority: P2)

Como administrador general, quiero crear roles y marcar qué permite cada uno, para adaptar el acceso a cómo trabaja el
equipo.

**Why this priority**: los tres roles iniciales bastan para aprobar negocios; esta historia evita cambiar el código cada vez
que cambie el equipo.

**Independent Test**: crear el rol "Supervisor" con dos permisos, dárselo a una persona y comprobar que hace solo eso;
quitarle uno y comprobar que lo pierde en su siguiente acción.

**Acceptance Scenarios**:

1. **Given** el administrador general, **When** abre "Roles", **Then** ve cada rol con su nivel, sus permisos y cuántas
   personas lo tienen.
2. **Given** un nombre que nadie usa, un nivel y al menos un permiso, **When** crea el rol, **Then** ya se puede asignar.
3. **Given** un rol asignado a varias personas, **When** cambia sus permisos, **Then** antes de guardar se le dice a
   cuántas afecta, y al guardar rige desde la siguiente acción de cada una.
4. **Given** el rol de administrador general, **When** intenta cambiarlo o desactivarlo, **Then** se rechaza.
5. **Given** un rol cualquiera, **When** intenta darle los permisos de administrar cuentas o roles, **Then** no están
   disponibles: son solo del administrador general.
6. **Given** un rol que ya no se usa, **When** lo desactiva, **Then** no se puede asignar a nadie más; quien lo tiene lo
   conserva hasta que se le quite. El rol no se borra.
7. **Given** dos administradores que cambian el mismo rol a la vez, **When** ambos guardan, **Then** solo vale el primero y
   el segundo ve los datos actuales.

### User Story 8 - Publicar textos legales nuevos (Priority: P3)

Como administrador general, quiero publicar versiones nuevas de los términos y del aviso de privacidad, para mantenerlos al
día sin cambiar el código. Pedida por Anthony el 2026-12-26; va en la fase 6B.

**Independent Test**: publicar unos términos nuevos y comprobar que una persona con cuenta debe aceptarlos al entrar, y que
su aceptación anterior sigue guardada.

**Acceptance Scenarios**:

1. **Given** el administrador general, **When** abre "Textos legales", **Then** ve cada versión, su fecha y cuántas personas la
   aceptaron o la vieron, sin sus nombres.
2. **Given** un borrador, **When** lo guarda, **Then** solo se ve en el panel y muestra cómo quedará.
3. **Given** un borrador, **When** lo publica y confirma, **Then** pasa a ser la versión vigente y queda en el historial.
4. **Given** una versión publicada, **When** alguien intenta cambiarla o borrarla, **Then** se rechaza, también en la base.
5. **Given** términos nuevos, **When** una persona con cuenta entra, **Then** ve la misma ventana del registro y debe aceptarlos
   para continuar; puede cerrar sesión sin aceptar.
6. **Given** un aviso de privacidad nuevo, **When** la persona entra, **Then** se le muestra y queda constancia, sin pedir que
   acepte otra vez los términos.

### Edge Cases

- El propietario envía los documentos mientras otra administradora del mismo negocio los reemplaza: solo se envía lo que
  ambas ven; la otra recibe aviso de que cambió.
- La subida se corta a la mitad: no queda un documento a medias ni se pierde el anterior.
- Se desactiva a un agente con un negocio abierto: no puede guardar y el negocio sigue disponible para otro.
- El servicio de cuentas no responde: el panel no muestra nada privado y ofrece reintentar.
- Un negocio suspendido conserva sus datos, su equipo y sus locales.

## Requirements *(mandatory)*

### Functional Requirements

**Roles y permisos**

- **FR-001**: El sistema MUST tener roles internos con un nivel (operativo, táctico o estratégico), cada uno con una
  lista de permisos. El sistema empieza con los tres de la tabla.
- **FR-002**: Los permisos MUST ser los siguientes, y el sistema MUST verificarlos en el servidor en cada acción:

  | Permiso | Administrador general | Agente de incorporación | Gerente de proveedores |
  |---|---|---|---|
  | Nivel | Operativo | Operativo | Táctico |
  | Crear, activar y desactivar cuentas internas | Sí | No | No |
  | Dar y quitar roles | Sí | No | No |
  | Crear, cambiar y desactivar roles | Sí | No | No |
  | Ver el historial interno | Sí | No | No |
  | Buscar por correo, bloquear y desbloquear cuentas de clientes | Sí | No | No |
  | Ver datos y documentos de negocios en revisión | No | Sí | Sí |
  | Aceptar u observar documentos | No | Sí | No |
  | Aprobar, rechazar, suspender y reactivar negocios | No | No | Sí |

- **FR-003**: Una cuenta interna MUST poder tener varios roles, y suma sus permisos.
- **FR-004**: Quitar un rol o desactivar una cuenta MUST tener efecto desde la siguiente acción de esa persona.
- **FR-033**: El administrador general MUST poder crear un rol con un nombre único, un nivel y al menos un permiso, y cambiar
  su nombre, descripción, nivel y permisos.
- **FR-034**: El rol de administrador general y el de cliente MUST NOT poder cambiarse ni desactivarse.
- **FR-035**: Los permisos de administrar cuentas y de administrar roles MUST ser solo del administrador general. Con
  cualquiera de los dos, otra persona podría darse a sí misma el control a través de alguien más.
- **FR-036**: Cambiar los permisos de un rol MUST regir desde la siguiente acción de quienes lo tienen, y el sistema MUST
  decir antes a cuántas personas afecta.
- **FR-037**: Un rol MUST NOT poder borrarse. Desactivado, no se asigna a nadie más. Cada cambio queda en el historial con los
  permisos agregados y quitados.
- **FR-038**: El inicio del panel MUST mostrar las cuentas internas activas y los negocios por revisar y por decidir. El
  administrador general ve solo la cantidad de negocios, sin sus datos.
- **FR-005**: Quien no tiene un permiso MUST NOT poder saber si lo que pidió existe.

**Cuentas internas**

- **FR-006**: Las cuentas internas MUST ser distintas de las de clientes. No pueden registrar negocios, pertenecer a uno
  ni alquilar, para que nadie apruebe su propio negocio con la misma cuenta.
- **FR-007**: Una cuenta interna MUST NOT poder crearse desde el registro público. La primera se crea desde el servidor,
  solo si no hay un administrador general activo.
- **FR-008**: Solo un administrador general MUST poder crear cuentas internas, con nombre, correo y al menos un rol.
- **FR-009**: La persona MUST elegir su contraseña con un enlace de activación de un solo uso que vence a las 48 horas.
  El enlace se muestra una vez, no se registra, y generar otro anula el anterior.
- **FR-010**: Siempre MUST quedar al menos un administrador general activo, también con cambios simultáneos.
- **FR-011**: Un administrador general MUST NOT poder cambiar sus propios roles ni desactivarse.
- **FR-012**: La sesión de una cuenta interna MUST vencer a las 8 horas.
- **FR-013**: Las cuentas internas MUST seguir las reglas de contraseña y bloqueo de R1. El segundo factor llega en R5 y
  MUST ser obligatorio para ellas antes de aceptar usuarios reales.
- **FR-014**: El administrador general MUST poder ver la lista de cuentas internas con su estado, roles y último acceso.

**Documentos del negocio**

- **FR-015**: Quien administra un negocio MUST poder cargar, reemplazar y enviar los documentos exigidos:

  | Tipo de contribuyente | Documentos |
  |---|---|
  | Persona natural con cédula | RUC · cédula |
  | Persona extranjera sin cédula | RUC · pasaporte o documento de identidad |
  | Sociedad privada | RUC · nombramiento del representante legal · su documento de identidad |
  | Entidad pública | RUC · documento que designa a su autoridad · su documento de identidad |

- **FR-016**: El sistema MUST aceptar solo PDF, JPG y PNG de hasta 5 MB, y comprobarlo por el contenido del archivo.
- **FR-017**: Los documentos MUST guardarse cifrados y verse solo por quien administra ese negocio y por el personal con
  permiso. Un miembro del negocio ve el estado, no los documentos.
- **FR-018**: Cada vez que el personal ve un documento MUST quedar registrado quién, cuál y cuándo. Si no se puede
  registrar, no se muestra. Lo mismo vale para la lista y los datos de un negocio (constitución, principio IX, regla 6). El
  personal ve un negocio desde que envía documentos por primera vez.
- **FR-019**: Antes de cargar, el sistema MUST informar para qué se usan los documentos y quién los verá, con una nueva
  versión del aviso de privacidad.

**Revisión y decisión**

- **FR-020**: El estado de un negocio MUST ser uno de estos, y solo cambiar así:

  | Estado | Pasa a | Quién |
  |---|---|---|
  | Pendiente | En revisión | Propietario, al enviar todos los documentos |
  | En revisión | Con observaciones · Por decidir | Agente |
  | Con observaciones | En revisión | Propietario, al corregir |
  | Por decidir | Verificado · Rechazado | Gerente |
  | Rechazado | En revisión | Propietario, al enviar documentos nuevos |
  | Verificado | Suspendido | Gerente |
  | Suspendido | Verificado, si no cambió su RUC ni su tipo de contribuyente | Gerente |
  | Suspendido | Pendiente, si cambió alguno mientras estaba suspendido | Gerente, al reactivarlo |
  | Cualquiera, salvo Suspendido | Pendiente | Sistema, al corregirse el RUC |
  | En revisión, Con observaciones, Por decidir, Verificado o Rechazado | Pendiente | Sistema, al cambiar el tipo de contribuyente |

  Al volver a Pendiente hay que cargar y enviar otra vez los documentos. Con observaciones solo se cambian los
  observados. Las cargas tienen un límite de 30 por cuenta en 24 horas.

- **FR-021**: Observar, rechazar, suspender y reactivar MUST exigir un motivo de 10 a 500 caracteres, que ve quien
  administra el negocio.
- **FR-022**: Solo un negocio verificado podrá publicar ofertas (RN-010). El catálogo (R3) aplica esta regla.
- **FR-023**: Un negocio suspendido MUST NOT cambiar de estado al corregir su RUC o su tipo de contribuyente. Si cambió
  alguno, al reactivarlo MUST pasar a Pendiente y enviar otra vez sus documentos; si no, vuelve a Verificado.
- **FR-024**: Una decisión MUST rechazarse si el negocio cambió desde que se abrió.
- **FR-025**: Quien administra un negocio MUST ver su historial de estados con fecha y motivo, sin el nombre del personal:
  aparece "SpaceGlobal".

**Historial**

- **FR-026**: El sistema MUST registrar cada acción interna con persona, acción, fecha y motivo, sin poder modificarla
  ni borrarla (RN-014).
- **FR-027**: El administrador general MUST poder consultar ese historial y filtrarlo por cargo o nivel,
  persona, acción y fechas. El de negocios, además, por país, provincia y ciudad del negocio. El cargo que cuenta es el que
  la persona tenía al hacer cada cosa, y las personas se ofrecen solo dentro de un cargo.
- **FR-044**: El historial MUST abrir solo con los cambios. Entrar, salir y consultar siempre se registra y se ve al
  pedirlo.

**Cuentas de clientes**

- **FR-029**: El administrador general MUST poder buscar una cuenta por su correo exacto, y bloquearla o desbloquearla.
  Cada búsqueda y cada cambio queda registrado.
- **FR-030**: Bloquear una cuenta MUST cerrar sus sesiones de inmediato e impedir que entre, sin borrar nada.
- **FR-031**: Bloquear una cuenta y desactivar una interna MUST exigir un motivo de una lista, para no escribir datos
  personales en el historial.
- **FR-032**: Ninguna cuenta MUST poder borrarse desde el panel.

**Textos legales (fase 6B)**

- **FR-039**: Solo el administrador general MUST poder escribir y publicar versiones de los términos y del aviso de
  privacidad. El permiso es reservado, como los de cuentas y roles (FR-035).
- **FR-040**: Una versión publicada MUST NOT poder cambiarse ni borrarse. Publicar exige confirmar y queda en el historial.
- **FR-041**: Con términos nuevos, cada persona MUST aceptarlos la próxima vez que entre; con un aviso nuevo, MUST verlo. Cada
  constancia se agrega sin tocar las anteriores.
- **FR-042**: Nadie MUST poder aceptar por otra persona ni cambiar su constancia.
- **FR-043**: Un texto MUST guardarse y mostrarse como texto, sin interpretar código.

**Generales**

- **FR-028**: Las pantallas MUST cumplir WCAG 2.2 AA, funcionar desde 320 px y tener sus textos en archivos de idioma.

### Key Entities

- **Rol y permiso**: qué puede hacer cada persona interna. El rol tiene un nivel.
- **Cuenta interna**: persona que trabaja en SpaceGlobal, con uno o más roles y un estado.
- **Activación**: enlace de un solo uso para elegir la contraseña.
- **Expediente del negocio**: estado de verificación (existe desde R2).
- **Documento**: archivo enviado, con su tipo, estado y observación.
- **Decisión**: aprobación, rechazo, suspensión o reactivación, con responsable, fecha y motivo.

## Success Criteria *(mandatory)*

- **SC-001**: El administrador general crea una cuenta interna y entrega su enlace en menos de 2 minutos.
- **SC-002**: Un propietario con sus documentos listos los envía en menos de 5 minutos.
- **SC-003**: En el 100 % de las pruebas, una cuenta sin el permiso no puede ver ni hacer la acción, tampoco con la
  dirección directa.
- **SC-004**: En el 100 % de las pruebas simultáneas queda al menos un administrador general activo.
- **SC-005**: Tras quitar un rol o desactivar una cuenta, su siguiente acción se rechaza en el 100 % de los casos.
- **SC-006**: El 100 % de las consultas de documentos y de las decisiones aparece en el historial.
- **SC-007**: En una copia de la base y de los archivos, ningún documento se puede leer.
- **SC-009**: En el 100 % de las pruebas, ningún rol creado desde el panel permite administrar cuentas o roles.
- **SC-008**: Las consultas habituales del panel responden en menos de 2 segundos en el 95 % de los casos.

## Assumptions

- **Sin correos hasta R5**: el administrador general entrega el enlace de activación por su cuenta, y el propietario ve
  el resultado al entrar a su negocio.
- **Lista de permisos fija**: desde el panel se elige qué permisos tiene un rol, pero no se crean permisos: cada uno necesita
  una función en el código. La lista crece con cada módulo.
- **Un mismo empleado puede ser agente y gerente** mientras el equipo sea pequeño. El historial muestra con qué cuenta se
  hizo cada paso.
- **El derecho a alquilar cada local** (escritura o contrato) se revisa con cada espacio, en el catálogo.
- **Territorio**: por ahora los roles valen para todo Ecuador. RN-016 se aplica al habilitar otras regiones.
- **Sin consulta en línea al SRI ni al Registro Civil**: el agente compara a mano.
- **Eliminar los datos de una cuenta** a pedido de su titular sigue pendiente antes de aceptar usuarios reales
  (constitución, principio IX, regla 9). Bloquear no lo reemplaza.
- **Persona extranjera sin cédula**: el documento de identidad se agregó por ser un tipo de contribuyente de R2.
- **Los textos los revisa un abogado** antes de aceptar usuarios reales: el panel publica lo escrito, no comprueba que cumpla
  la ley.
- **Fuera de alcance**: evaluar proveedores (CU-T-013), comisiones (CU-T-015), roles de los demás departamentos,
  reportes tácticos y estratégicos, y avisos por correo.
- **Dependencias**: R1 (cuentas y sesiones) y R2 (negocios y estado de verificación).
