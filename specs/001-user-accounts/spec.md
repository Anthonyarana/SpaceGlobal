# Feature Specification: Cuentas de usuario

**Feature Branch**: `001-user-accounts`

**Created**: 2026-12-23

**Status**: Aprobada por Anthony Arana el 2026-12-23

**Input**: Hoja de ruta: `ROADMAP.md` → entrada **R1**. "Un visitante crea una cuenta con nombre, correo
único y contraseña, inicia sesión, ve y corrige sus datos y cierra sesión. La cuenta se bloquea 15 minutos
tras 5 intentos fallidos. La sesión dura 7 días. No se exige confirmar el correo."

**Trazabilidad**: CU-O-001 · RF-O-001 · HU-O-001 · RN-014 · RN-021 · RNF-001, 002, 004, 008, 009, 010,
011, 014, 016 y 019

## Clarifications

### Session 2026-12-23

- Q: ¿Cuántos intentos se permiten desde un mismo origen? → A: 20 accesos fallidos cada 15 minutos y 10
  registros por hora.
- Q: ¿Quién puede crear una cuenta? → A: Solo mayores de 18 años, que lo declaran al registrarse.
- Q: ¿Cómo debe ser la contraseña? → A: Mínimo 12 caracteres, sin obligar a usar símbolos ni mayúsculas.
- Q: ¿Se incluye un segundo factor de acceso? → A: Sí, mediante un código enviado por correo. Se hace en el
  módulo R5, cuando el sistema pueda enviar correos. No forma parte de este módulo.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Crear una cuenta (Priority: P1)

Como visitante, quiero crear una cuenta con mi nombre, correo y contraseña, para poder contratar u ofrecer
espacios de forma segura.

**Why this priority**: sin cuentas no se puede saber quién publica, quién reserva ni quién paga.

**Independent Test**: registrar a una persona nueva y comprobar que la cuenta existe y que ve su página
"Mi cuenta".

**Acceptance Scenarios**:

1. **Given** un visitante con un correo no registrado, **When** completa los datos obligatorios, declara
   ser mayor de edad y acepta los términos, **Then** se crea la cuenta, inicia sesión automáticamente y ve
   "Mi cuenta".
2. **Given** que ya existe la cuenta `ana@ejemplo.com`, **When** alguien se registra con
   ` ANA@ejemplo.com `, **Then** el sistema rechaza el registro y sugiere iniciar sesión.
3. **Given** un visitante que escribe una contraseña de menos de 12 caracteres o de uso muy común,
   **When** envía el formulario, **Then** el sistema la rechaza y explica el motivo junto al campo.
4. **Given** un visitante que no acepta los términos, **When** envía el formulario, **Then** no se crea la
   cuenta y se conserva lo que escribió, excepto la contraseña.

---

### User Story 2 - Iniciar y cerrar sesión (Priority: P1)

Como cliente registrado, quiero iniciar y cerrar sesión, para usar mi cuenta y protegerla cuando termino.

**Why this priority**: es la otra mitad del acceso; junto con el registro forma la versión mínima útil.

**Independent Test**: con una cuenta existente, entrar, ver "Mi cuenta", salir y comprobar que esa página ya
no es accesible.

**Acceptance Scenarios**:

1. **Given** una cuenta activa, **When** la persona escribe su correo y contraseña correctos, **Then** entra
   y ve "Mi cuenta".
2. **Given** un correo inexistente o una contraseña equivocada, **When** se intenta entrar, **Then** aparece
   el mismo mensaje en ambos casos, sin revelar cuál dato falló.
3. **Given** una sesión abierta, **When** la persona cierra sesión, **Then** esa sesión deja de servir de
   inmediato, incluso si alguien copió sus datos de acceso temporales.
4. **Given** una sesión iniciada hace 7 días, **When** la persona intenta usar una página privada,
   **Then** debe iniciar sesión otra vez.
5. **Given** un visitante sin sesión, **When** abre una página privada, **Then** llega al inicio de sesión y,
   al entrar, vuelve a la página que quería ver.

---

### User Story 3 - Bloqueo por intentos fallidos (Priority: P2)

Como dueño de una cuenta, quiero que se bloquee temporalmente si alguien intenta adivinar mi contraseña,
para que no puedan entrar por insistencia.

**Why this priority**: protege las cuentas; necesita que el inicio de sesión ya funcione.

**Independent Test**: fallar 5 veces seguidas, probar la contraseña correcta y comprobar que se rechaza
hasta que pasen 15 minutos.

**Acceptance Scenarios**:

1. **Given** una cuenta con 4 intentos fallidos seguidos, **When** falla el quinto, **Then** la cuenta queda
   bloqueada durante 15 minutos.
2. **Given** una cuenta bloqueada, **When** se escribe la contraseña correcta, **Then** no se permite entrar
   y se muestra el mismo mensaje general.
3. **Given** que pasaron los 15 minutos, **When** se escribe la contraseña correcta, **Then** la persona
   entra y la cuenta de intentos vuelve a cero.
4. **Given** una cuenta con 3 intentos fallidos, **When** la persona entra correctamente, **Then** la cuenta
   de intentos vuelve a cero.
5. **Given** una persona con una sesión abierta, **When** otra provoca el bloqueo de su cuenta, **Then** la
   sesión que ya estaba abierta sigue funcionando.

---

### User Story 4 - Ver y corregir mis datos (Priority: P2)

Como cliente, quiero ver y corregir mis datos personales y cambiar mi contraseña, para mantener mi
información al día y ejercer mis derechos.

**Why this priority**: la constitución exige poder ver y corregir los datos desde el primer módulo.

**Independent Test**: cambiar el nombre, el correo y la contraseña de una cuenta, y volver a entrar con los
datos nuevos.

**Acceptance Scenarios**:

1. **Given** una sesión abierta, **When** la persona abre "Mi cuenta", **Then** ve su nombre, correo,
   teléfono, idioma, zona horaria y los consentimientos que dio, con su fecha.
2. **Given** una sesión abierta, **When** corrige su nombre, teléfono, idioma o zona horaria, **Then** el
   cambio se guarda y se muestra de inmediato.
3. **Given** una sesión abierta, **When** cambia su correo, **Then** debe escribir su contraseña actual y el
   correo nuevo no puede pertenecer a otra cuenta.
4. **Given** una sesión abierta, **When** cambia su contraseña, **Then** debe escribir la actual, y se
   cierran las sesiones abiertas en otros dispositivos.

### Edge Cases

- Dos personas envían el registro con el mismo correo al mismo tiempo: solo se crea una cuenta.
- La persona pulsa "Crear cuenta" dos veces seguidas: no se crean cuentas repetidas.
- Alguien intenta entrar muchas veces con correos que no existen: el sistema limita los intentos desde el
  mismo origen y no revela cuáles existen.
- Una contraseña con espacios, tildes o emojis: se acepta exactamente como se escribió.
- El servicio de datos no está disponible: se muestra un aviso claro y no se da acceso.
- La persona corrige un dato en dos ventanas a la vez: la segunda recibe un aviso de que los datos
  cambiaron y no los sobrescribe sin saberlo.
- Alguien usa el correo de otra persona para registrarse: es posible mientras no se confirme el correo. La
  cuenta queda marcada como "correo sin confirmar".

## Requirements *(mandatory)*

### Functional Requirements

**Registro**

- **FR-001**: El sistema MUST permitir crear una cuenta con nombre completo, correo y contraseña. El
  teléfono es opcional.
- **FR-002**: El correo MUST ser único, sin distinguir mayúsculas ni espacios al inicio o al final, incluso
  ante registros simultáneos.
- **FR-003**: La contraseña MUST tener entre 12 y 128 caracteres. No se exigen mayúsculas, números ni
  símbolos.
- **FR-004**: El sistema MUST rechazar contraseñas de uso muy común o que contengan el nombre de la
  plataforma.
- **FR-005**: La persona MUST declarar que tiene 18 años o más y aceptar los términos del servicio.
- **FR-006**: El sistema MUST mostrar el aviso de privacidad antes de crear la cuenta y registrar qué versión
  mostró.
- **FR-005 y FR-006, forma de mostrarlos** (2026-12-26): marcar "Acepto los términos y condiciones" abre una sola ventana con
  los términos y, al final, el aviso de privacidad. La casilla MUST quedar marcada solo con "Acepto", que se activa al
  llegar al final del texto. Se envía la versión que se mostró. Los textos vigentes se leen siempre en `/terminos`.
- **FR-008**: Toda cuenta nueva MUST recibir solo el rol de cliente y quedar marcada como "correo sin
  confirmar". Nadie puede elegir otro rol al registrarse.

**Acceso y sesiones**

- **FR-009**: El sistema MUST permitir iniciar sesión con correo y contraseña.
- **FR-010**: Todo inicio de sesión fallido MUST mostrar el mismo mensaje, tanto si el correo no existe como
  si la contraseña es incorrecta o la cuenta está bloqueada: "Correo o contraseña incorrectos. Tras 5 intentos
  fallidos, el acceso se bloquea 15 minutos."
- **FR-011**: La sesión MUST terminar 7 días después de iniciarse, aunque se haya usado durante ese tiempo.
- **FR-012**: Al cerrar sesión, esa sesión MUST quedar inservible de inmediato.
- **FR-013**: Una persona MUST poder tener sesiones en varios dispositivos. Cerrar una no cierra las demás.
- **FR-014**: Las páginas privadas MUST exigir una sesión vigente.

**Protección**

- **FR-015**: Cinco intentos fallidos seguidos MUST bloquear el inicio de sesión de esa cuenta durante 15
  minutos. Los intentos realizados durante el bloqueo no lo alargan.
- **FR-016**: Un inicio de sesión correcto o el fin del bloqueo MUST volver a cero la cuenta de intentos.
- **FR-017**: Desde un mismo origen, el sistema MUST permitir como máximo 20 accesos fallidos cada 15 minutos
  y 10 registros por hora. Al superarlos, informa cuánto falta para volver a intentar.

**Datos de la persona**

- **FR-018**: La persona MUST poder ver todos los datos personales de su cuenta y sus consentimientos.
- **FR-019**: La persona MUST poder corregir su nombre, teléfono, correo, idioma y zona horaria.
- **FR-020**: Cambiar el correo o la contraseña MUST exigir la contraseña actual.
- **FR-021**: Al cambiar la contraseña, MUST cerrarse las sesiones de los demás dispositivos.
- **FR-023**: Una persona MUST NOT poder ver ni cambiar los datos de otra.
- **FR-031**: El sistema MUST permitir como máximo 5 intentos de cambio de correo por hora y por cuenta,
  cualquiera que sea su resultado (cambiado, correo ya registrado o contraseña actual equivocada). Al superarlo,
  informa cuánto falta para volver a intentar. Así el cambio de correo no sirve para averiguar sin límite qué
  correos están registrados. Agregado el 2026-12-24.

**Privacidad y registro**

- **FR-024**: Las contraseñas MUST NOT poder leerse, ni siquiera por los administradores. Dos personas con la misma
  contraseña MUST tener valores guardados distintos.
- **FR-025**: El nombre, el correo y el teléfono MUST ser ilegibles para quien obtenga solo una copia de los
  datos almacenados.
- **FR-026**: Cada aceptación MUST conservar la fecha y qué versión del texto se aceptó, sin sobrescribir
  los anteriores. El texto de cada versión se guarda una sola vez y es común para todas las personas.
- **FR-027**: El sistema MUST registrar los registros de cuenta, accesos correctos y fallidos, bloqueos,
  cierres de sesión y cambios de datos, con responsable, fecha y motivo, sin incluir contraseñas ni datos
  personales legibles.

**Presentación**

- **FR-028**: Las pantallas MUST poder usarse con teclado y lector de pantalla, y funcionar en teléfono y
  computador.
- **FR-029**: Los textos MUST estar preparados para traducirse. El primer idioma es el español.
- **FR-030**: Los campos de contraseña MUST permitir pegar, usar gestores de contraseñas y mostrar lo escrito.

### Datos personales y finalidad

| Dato | Obligatorio | Para qué se usa |
|---|---|---|
| Nombre completo | Sí | Identificar a la persona en sus contrataciones |
| Correo | Sí | Iniciar sesión y, más adelante, enviar avisos |
| Teléfono | No | Contacto durante una contratación |
| Idioma y zona horaria | Sí, con valor inicial | Mostrar textos, fechas y horas correctamente |
| Dirección de red y dispositivo | Automático | Detectar accesos indebidos |

No se piden cédula, fecha de nacimiento, dirección ni datos de pago.

### Key Entities *(include if feature involves data)*

- **Usuario**: persona con una cuenta. Tiene nombre, correo, teléfono opcional, idioma, zona horaria, estado
  y si su correo está confirmado.
- **Credencial**: la prueba de acceso de un usuario, los intentos fallidos y el fin del bloqueo.
- **Sesión**: un acceso vigente en un dispositivo, con inicio, vencimiento y cierre.
- **Rol**: tipo de usuario. En este módulo solo se asigna el de cliente.
- **Consentimiento**: lo que la persona aceptó o conoció, con versión y fecha. **Es nueva**: no está
  en el modelo de datos actual.
- **Texto legal**: cada versión de los términos y del aviso de privacidad. **Es nueva**.
- **Registro de actividad**: constancia de los hechos importantes de la cuenta.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Una persona nueva completa el registro en menos de 2 minutos.
- **SC-002**: El 95 % de los inicios de sesión termina en menos de 2 segundos.
- **SC-003**: De 50 registros simultáneos con el mismo correo, se crea exactamente una cuenta.
- **SC-004**: El 100 % de los intentos hechos durante un bloqueo se rechaza, incluso con la contraseña
  correcta.
- **SC-005**: Al revisar una copia de los datos almacenados y de los registros, no aparece ninguna contraseña,
  nombre, correo ni teléfono legible.
- **SC-006**: Una sesión cerrada o vencida se rechaza en el 100 % de las pruebas.
- **SC-007**: Al menos 9 de cada 10 personas de prueba se registran y vuelven a entrar sin ayuda.
- **SC-008**: Las pantallas no presentan incumplimientos conocidos de accesibilidad de nivel AA.

## Assumptions

- **Correo sin confirmar**: se acepta el riesgo de que alguien use un correo ajeno hasta el módulo R5, que
  envía correos. No se admiten usuarios reales antes de eso.
- **Contraseña olvidada**: no hay recuperación hasta R5. En las pruebas se crea una cuenta nueva.
- **Correo ya registrado**: el registro sí informa que el correo existe, porque aún no es posible avisar por
  correo. El límite de intentos reduce el abuso.
- **Mayoría de edad**: la persona solo la declara; no se verifica con documentos.
- **Segundo factor**: queda fuera de este módulo. Llega en R5: cada persona decide si lo activa. Si lo
  tiene activo, después de escribir bien su contraseña recibe por correo un código de 6 dígitos, y no entra hasta
  escribirlo.
- **Publicidad**: no se envía, así que no se pide permiso. FR-007 y FR-022 se retiraron el 2026-12-23 y sus
  números no se reutilizan. Se pedirá aparte y desmarcada cuando exista.
- **Textos legales**: se usan borradores identificados como tales hasta su revisión profesional.
- **Fuera de alcance**: cuentas internas (CU-O-002), permisos detallados, acceso con Google u otros
  proveedores, y descarga o eliminación de la cuenta.
- **Dependencias**: ninguna; es el primer módulo.
