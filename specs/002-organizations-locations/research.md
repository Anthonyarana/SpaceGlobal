# Research: Organizaciones y ubicación

Fuentes consultadas el 2026-12-24. Versiones de npm consultadas en el registro ese mismo día.

## 1. Dónde vive el módulo

**Decision**: servicio nuevo, `svc-organizations` (NestJS), con su propia base `sg_organizations` y los esquemas
`organizacion` y `proveedores`. La ubicación de la persona y el aviso de privacidad se quedan en `svc-identity`.

**Rationale**:

- La constitución asigna `organizacion` y `proveedores` a `svc-organizations` ("Dueño de cada esquema") y prohíbe
  que un servicio escriba en los esquemas de otro (principio III).
- El documento de arquitectura (vista ArchiMate, elemento `ms_org`) ubica el **Organization Service** en la
  fase 1, con el servicio "Gestión de organizaciones y territorios" y el objeto de datos "Organización, sucursal,
  país y región". La verificación pertenece a "Proveedor, documento y verificación" (`do_proveedor`), que es el
  esquema `proveedores`.
- El país, la provincia y la ciudad de la persona son datos personales de la cuenta. Su dueño es `svc-identity`
  (principio IX, regla 4), igual que el nombre y el correo. `svc-organizations` guarda solo `usuario_id`.
- El aviso de privacidad y los consentimientos ya viven en `identidad.documento_legal` y
  `identidad.consentimiento`.

**Alternatives considered**: poner las empresas dentro de `svc-identity`. Es más simple al principio, pero
contradice la tabla de dueños de la constitución y obligaría a separarlo después, con una migración de datos.

## 2. Catálogo de provincias y cantones

**Decision**: el catálogo se genera desde el archivo oficial del INEC y se guarda, con sus metadatos, en un paquete
nuevo, `packages/geo`. `svc-organizations` lo carga en sus tablas mediante una migración de datos. `svc-identity` y
la web lo leen del paquete. Una prueba comprueba que el paquete y la migración coinciden.

**Fuente**: Instituto Nacional de Estadística y Censos (INEC), Dirección de Cartografía Estadística y Operaciones
de Campo, **Clasificador Geográfico Estadístico 2026**, "Esquema de codificación de la división político
administrativa del país (actualizado al 31 de diciembre de 2025)", y su archivo **Códigos DPA 2026**:

- <https://aplicaciones2.ecuadorencifras.gob.ec/SIN/descargas/cdpa2026.xlsx> (hojas `CODIGOS`, `PROVINCIAS`,
  `CANTONES` y `PARROQUIAS`; columnas `DPA_PROVIN`, `DPA_DESPRO`, `DPA_CANTON`, `DPA_DESCAN`).
- <https://aplicaciones2.ecuadorencifras.gob.ec/SIN/descargas/cge2026.pdf> (documento explicativo, 49 páginas).
- Página de descarga: Sistema Integrado de Consultas de Clasificaciones y Nomenclaturas,
  <https://aplicaciones2.ecuadorencifras.gob.ec/SIN/>. Las clasificaciones del INEC son de uso oficial por el
  Decreto Ejecutivo 1191 del 19 de agosto de 1999, según esa página.

**Archivos leídos el 2026-12-24** (SHA-256):

- `cdpa2026.xlsx`: `0d0ae33a0a0023ed44abcaa6b38a1c173fbda423e368a8f12bedda59d65d8f3a`
- `cge2026.pdf`: `d77a2216ad976d84dfa1a9ce0d42abbaea47f9d11ef3897f40eea05b80f3dfe5`

Si el INEC publica otro archivo con el mismo nombre, la huella cambia y el import lo detecta.

**Contenido verificado** al leer el archivo:

- 24 provincias, con códigos de 2 dígitos del `01` (Azuay) al `24` (Santa Elena).
- 222 cantones de esas provincias, con códigos de 4 dígitos (provincia + cantón). Por ejemplo, `1701` es "Distrito
  Metropolitano de Quito", y `2001`, `2002` y `2003` son los cantones de Galápagos.
- El código `90`, "Zona en estudio", no es una provincia. Agrupa territorios en disputa (por ejemplo, "Las
  Golondrinas" o "El Piedrero"). **No se carga**: ni la persona ni la empresa pueden elegirlo.
- El archivo trae los nombres en mayúsculas ("DISTRITO METROPOLITANO DE QUITO"). Se guarda el nombre oficial tal
  cual y un nombre para mostrar ("Distrito Metropolitano de Quito"), generado con reglas del español y revisado
  en una prueba de instantánea.

**Procedimiento**: un script (`scripts/geo/import-inec-dpa.ts`) lee el archivo y produce
`packages/geo/data/ec.json` con la fuente, la URL, la fecha de corte y la huella SHA-256 del archivo leído. Así
se sabe exactamente de qué versión salió cada dato. Las parroquias no se cargan como lista: el módulo pide solo
provincia y ciudad.

**Cabecera cantonal** (agregado el 2026-12-24): la lista se llama "Ciudad" pero contiene cantones, y quien busca
"Puyo", "Macas", "Sangolquí" o "Puerto Ayora" no los encontraba, porque son cabeceras de los cantones Pastaza,
Morona, Rumiñahui y Santa Cruz. El mismo archivo verificado trae la cabecera en la hoja `PARROQUIAS` (columnas
`DPA_CANTON`, `DPA_PARROQ`, `DPA_DESPAR`): es la parroquia cuyo código `DPA_PARROQ` termina en `50`, por ejemplo
`160150` PUYO del cantón `1601` PASTAZA. La hoja repite cada parroquia una vez por cada parroquia urbana (la de
Cuenca aparece 15 veces), así que el import cuenta **códigos distintos**: cada uno de los 222 cantones tiene
exactamente uno, siempre con el mismo nombre y dentro del propio cantón; si no, se detiene. Los cantones del código
`90` no tienen ninguna y quedan fuera, como el resto de esa zona. Verificado al leer el archivo: 222 de 222; en 59
la cabecera tiene otro nombre que el cantón (p. ej. `1316` 24 de Mayo, cabecera Sucre; `2003` Santa Cruz, cabecera
Puerto Ayora).

- Cada ciudad del catálogo guarda el nombre oficial de su cabecera y un nombre para mostrar, con las mismas reglas
  que los demás nombres.
- La búsqueda encuentra por el nombre del cantón o por el de su cabecera, sin distinguir tildes ni mayúsculas. La
  opción muestra el cantón y, debajo, la cabecera cuando tiene otro nombre. Lo que se guarda es el código del
  cantón: no cambia ninguna columna de la persona, la empresa ni el establecimiento.

**Reglas del nombre para mostrar**: se pasa de mayúsculas a la forma habitual, sin cambiar letras ni tildes (vienen
del archivo). "de", "del" e "y" van en minúscula salvo al inicio; los artículos "el", "la", "los" y "las" van con
mayúscula porque forman parte del nombre ("Villa La Unión", "Puerto El Carmen de Putumayo"), salvo detrás de "de"
o "del" ("Santo Domingo de los Colorados"). Las listas completas quedan en la instantánea de
`packages/geo/src/geo.spec.ts` para revisarlas.

**Lectura del archivo** (decidido el 2026-12-24): el import usa **`read-excel-file` 9.3.25** (MIT), solo como
dependencia de desarrollo en el `package.json` raíz, con su punto de entrada para Node (`read-excel-file/node`). No
entra en ninguna imagen ni en el código de los servicios.

- **No se usa el paquete `xlsx` de npm**. Su última versión en el registro, 0.18.5, tiene dos vulnerabilidades
  sin corregir allí: CVE-2023-30533 (contaminación de prototipos al leer un archivo preparado; corregida en 0.19.3)
  y CVE-2024-22363 (expresión regular con tiempo de ejecución excesivo, ReDoS; corregida en 0.20.2). Las versiones
  corregidas solo se distribuyen fuera del registro de npm, desde el sitio de SheetJS.
- **Por qué `read-excel-file`**: se mantiene activamente (varias versiones en diciembre de 2026), tiene licencia
  MIT, pocas dependencias (`fflate`, `saxen`, `unzipper-esm`, `worker-f`) y lee las hojas por nombre, que es lo único
  que hace falta. Se fija la 9.3.25, publicada el 2026-12-07, en lugar de la más reciente: el paquete publica casi
  a diario, y así la versión lleva más de dos semanas publicada. Datos tomados del registro de npm el 2026-12-24.
- **Defensa adicional**: el script comprueba la huella SHA-256 de `cdpa2026.xlsx` (arriba) **antes** de leerlo, así
  que solo procesa el archivo oficial ya verificado. El CI de R1 audita solo las dependencias de producción
  (`pnpm audit --prod`); por eso se agrega una auditoría de las de desarrollo con nivel alto (tasks.md, T228).
- **Alternativas descartadas**: `exceljs` 4.4.0 (sin versiones nuevas desde 2023 y con más dependencias de
  compresión y archivos temporales); SheetJS 0.20 desde su sitio (corrige las dos CVE, pero queda fuera del registro
  y de la revisión de dependencias de CI); convertir a CSV a mano (paso manual que no se puede repetir igual);
  leer el XML del archivo con código propio (más código que mantener).

**Rationale**: los nombres y códigos vienen de la fuente y no de memoria. El paquete evita que `svc-identity`
dependa de `svc-organizations` para registrar una cuenta, lo que crearía una dependencia en ambos sentidos (ver
§6). Las tablas en `sg_organizations` dan integridad referencial a empresas y establecimientos (RNF-008).

**Alternatives considered**:

- Que `svc-identity` consulte a `svc-organizations` para validar la ciudad: el registro fallaría si
  `svc-organizations` estuviera caído, y los dos servicios dependerían uno del otro.
- Guardar el catálogo solo en el paquete, sin tablas: se pierden las claves foráneas en el servicio dueño.
- Cargar también parroquias: no se piden (principio IX, regla 1).

**Actualizaciones**: con un clasificador nuevo del INEC se genera otra versión del paquete y otra migración. Un
cantón que deja de existir queda marcado como no vigente: ya no se ofrece, pero los datos que lo usan se conservan
(caso límite de la especificación).

## 3. Zonas horarias de Ecuador

**Decision**: Ecuador tiene dos zonas en la base de datos de zonas horarias de IANA: `America/Guayaquil` (Ecuador
continental) y `Pacific/Galapagos` (Islas Galápagos), según `zone1970.tab`. La provincia `20` (Galápagos)
propone `Pacific/Galapagos`; las demás, `America/Guayaquil`.

**Rationale**: la constitución exige zonas IANA (principio VIII). Cubre el escenario 4 de la historia 3.

## 4. Validación del RUC

**Decision**: la estructura se revisa según el tipo de contribuyente, que la persona elige en el formulario:

| Tipo | Provincia (2 primeros) | Tercer dígito | Terminación | Dígito verificador |
|---|---|---|---|---|
| Persona natural con cédula | `01`–`24` o `30` | `0`–`6` | `001` | Módulo 10 de la cédula (10 primeros dígitos), siempre |
| Persona natural extranjera sin cédula | `01`–`24` | `9` | `001` | No se exige |
| Sociedad privada | `01`–`24` | `9` | `001` | No se exige |
| Entidad pública | `01`–`24` | `6` | `001` | No se exige |

Siempre son 13 dígitos. Se quitan espacios y guiones antes de validar y de calcular la huella.

**Códigos de provincia**: `01` a `24` son las provincias del INEC (§2). El `90` no se acepta. El `30` se acepta
solo para personas naturales con cédula: lo usan las cédulas de ecuatorianos inscritos en el exterior.
**Advertencia**: no se encontró una fuente oficial del Registro Civil ni del SRI que publique el código `30`. Solo
aparece en guías y validadores no oficiales. Se acepta porque rechazar un RUC real es peor que aceptar uno
inexistente, ya que el RUC no se usa para autenticar. Queda como pendiente para confirmar con el Registro Civil
(ver plan.md).

**Tercer dígito `6` en cédulas** (decidido el 2026-12-24): se acepta del `0` al `6` para personas naturales con
cédula, siempre con módulo 10 válido, porque hay indicios de cédulas reales con 6. Tampoco se encontró una
fuente oficial del Registro Civil que lo confirme o lo descarte, así que queda en el mismo pendiente que el
código `30`. Un `6` no se confunde con una entidad pública porque **la persona declara el tipo**: declarado como
persona natural, se exige el módulo 10; declarado como entidad pública, no. Ejemplos ficticios:
`1760000008001` es válido como persona natural (módulo 10 correcto: suma 12, verificador 8); `1760000000001` se
rechaza como persona natural (verificador 0 en lugar de 8) y se acepta como entidad pública.

**Persona extranjera sin cédula**: su número no se distingue por la estructura. El SRI genera su RUC con la misma
lógica que el de las sociedades [1], y solo el catastro del SRI sabe si un RUC que empieza con `XX9` es de una
sociedad o de una persona. Por eso **la persona declara el tipo** en el formulario, y el sistema comprueba que el
número sea coherente con lo declarado. Como todos los RUC se guardan cifrados (§5), una declaración equivocada no
deja ningún dato legible.

**Dígito verificador**: el SRI recomienda no aplicar el módulo 11 a sociedades, entidades públicas y personas
naturales extranjeras sin cédula, porque desde la nueva generación de números el secuencial puede tener más de 6
dígitos [1]. A la persona natural con cédula se le aplica el módulo 10 de su cédula, que son los 10 primeros
dígitos del RUC: los 9 primeros se multiplican por 2, 1, 2, 1, 2, 1, 2, 1, 2; a los productos mayores que 9 se les
resta 9; el décimo dígito debe ser `(10 − suma mod 10) mod 10`. Esta regla tampoco aparece en una página
oficial del SRI que se haya podido leer. Se toma de la estructura de la cédula y queda en el mismo pendiente que
el código `30`.

**Rationale**: cumple FR-012 y SC-004 sin rechazar RUC válidos.

**Alternatives considered**: deducir el tipo del tercer dígito (falla con los extranjeros sin cédula y con las
cédulas que empiezan con `XX6`); consultar el
SRI en línea (fuera de alcance en R2, según la especificación).

[1] SRI, "Comunicado Registro Único de Contribuyentes - RUC", 20 de octubre de 2021 (copia publicada por el
MINTEL en <https://minka.gob.ec/mintel/ge/rutr/gobec_forms/-/issues/32>). Ver spec.md, Referencias.

## 5. Cifrado y unicidad del RUC

**Decision**: el RUC se guarda cifrado con AES-256-GCM (`identificacion_cifrada`) y con una huella HMAC-SHA-256
(`identificacion_indice`), igual que el correo en R1 ([ADR 0003](../../docs/adr/0003-cifrado-datos-personales.md)).
La huella se calcula sobre `pais_codigo || ':' || ruc_normalizado`, con una clave propia de
`svc-organizations`. La restricción única `(pais_codigo, identificacion_indice)` impide repetirlo incluso ante
registros simultáneos (SC-003).

**Se cifra el RUC de todos los tipos**, no solo el de personas naturales. Así no depende de que el tipo declarado
sea correcto (§4), y el código es uno solo. También se cifran la razón social (en una persona natural es su nombre),
la dirección fiscal y **la dirección de cada establecimiento** (cualquiera de las dos puede ser un domicilio;
decidido el 2026-12-24 para el establecimiento). Las dos direcciones usan la misma clave y el mismo formato.
Qué dirección se muestra al público, y cómo, se decide en R3.

**Rationale**: FR-013, FR-033 y el principio IX, regla 3. La huella con clave evita que alguien con una copia de la
base pruebe los RUC posibles: el de una persona natural tiene relativamente pocas combinaciones.

**Consequence**: no se puede buscar por parte de la razón social ni de la dirección. No hace falta en R2. Cuando R3
publique ofertas, decidirá qué nombre y qué dirección se muestran en público.

**Alternatives considered**: cifrar solo el RUC de personas naturales (depende de la declaración); guardar el RUC
legible con una restricción única (incumple FR-033).

**Claves nuevas**: `organizations-pii-keys.json` (AES), `organizations-ruc-index-key` (HMAC del RUC) y
`organizations-origin-key` (HMAC de la dirección de red). Van en `/run/secrets`, fuera de Git, con el mismo
formato y la misma versión de clave que R1. Son distintas de las de `svc-identity`: cada servicio descifra solo
sus datos.

## 6. Sesión y datos de otras personas

**Decision**: `svc-identity` abre una **API interna** que no pasa por el gateway. Escucha en otro puerto (`3001`),
solo dentro de la red de Docker, y exige un token de servicio leído de `/run/secrets`, que se compara en tiempo
constante. Ofrece dos operaciones:

- `POST /internal/sessions/verify`: recibe el valor de la cookie `__Host-sg_session` y devuelve `userId`, si la
  cuenta todavía tiene que completar su país y cuándo vence la sesión. `svc-organizations` la llama en cada
  petición privada.
- `POST /internal/users/display`: recibe el usuario que pregunta, una lista de `usuario_id` y qué datos necesita
  (`name`, o `name` y `email`). Devuelve solo eso, nunca el teléfono (FR-039). Cada llamada deja constancia en
  `identidad.registro_actividad`: quién preguntó, con qué finalidad, cuántas personas y cuándo, sin datos legibles
  (principio IX, regla 6).

**Rationale**: `svc-organizations` no lee la base de identidad (principio III) y no necesita descifrar nombres ni
correos. Una sesión cerrada deja de servir de inmediato también en el nuevo servicio. Se descartó que el gateway
validara la sesión con `auth_request` y pasara el usuario en un encabezado: el servicio tendría que confiar en ese
encabezado.

**Alternatives considered**: copiar en `svc-organizations` el nombre y el correo de los miembros (duplica datos
personales y quedarían desactualizados); usar JWT entre servicios (no se puede revocar de inmediato, ver R1 §5).

**Consecuencia**: si `svc-identity` está caído, `svc-organizations` responde 503 a las peticiones privadas. La vista
previa de una invitación también necesita el nombre de quien invita, así que tampoco funciona.

## 7. Enlace de invitación

**Decision**:

- **Valor**: 256 bits aleatorios en base64url. En la base se guarda solo su hash SHA-256 (`token_hash`, único),
  como las sesiones de R1.
- **Va en el fragmento de la dirección**: `https://<dominio>/invitacion#t=<valor>`. Los navegadores nunca envían
  el fragmento al servidor, así que no aparece en los registros de Nginx ni en el encabezado `Referer`. La página
  lo lee, lo borra de la barra de direcciones (`history.replaceState`) y lo envía en el **cuerpo** de un `POST` a
  `/api/organizations/invitations/preview` (y luego a `/accept` o `/reject`).
- **Mientras la persona entra o crea su cuenta** (FR-047): el valor se guarda en `sessionStorage`, que pertenece
  solo a esa pestaña y sobrevive a las recargas. Así la persona puede recargar, iniciar sesión, crear su cuenta o
  completar su país y volver a la invitación. Se borra al aceptar, rechazar, cerrar sesión o recibir un enlace no
  válido. Nunca va en `localStorage` (permanente y compartido entre pestañas), en cookies (viajarían al servidor),
  en la URL de regreso ni en los registros. Detalle en plan.md, "Enlace de invitación en el navegador".
- **Creadora que deja de administrar** (FR-046): retirarle el acceso, cambiarle el papel o su salida cancelan en
  la misma transacción todas sus invitaciones pendientes. Crear una invitación toma el candado de la fila de la
  empresa (§9), así que no puede colarse una durante el retiro.
- **Registros**: Nginx no registra cuerpos. El registrador de `svc-organizations` enmascara el campo `token`, como
  hace R1 con `password`. Una prueba de integración busca el valor del token en todos los registros de una
  invitación completa y no debe encontrarlo.
- **Un solo uso**: aceptar, rechazar o cancelar cambian el estado con una única sentencia
  `UPDATE ... WHERE estado = 'PENDIENTE' AND vence_en > now() RETURNING`. De 20 aceptaciones simultáneas solo una
  tiene efecto (SC-011).
- **Vencimiento**: `vence_en = creada_en + 7 días`. Una invitación vencida es una pendiente con `vence_en`
  pasada: se calcula al leer y no hace falta una tarea programada.
- **Respuesta para enlaces no vigentes**: aceptado, rechazado, cancelado, vencido o inexistente dan la misma
  respuesta (404 `INVITATION_NOT_AVAILABLE`), sin datos (FR-040).
- **Límite**: 30 consultas de enlaces cada 15 minutos por origen (FR-024). Una búsqueda a ciegas en 2^256 valores
  no tiene ninguna posibilidad. El límite sirve para no dar una herramienta de sondeo y para proteger el servicio.

**Rationale**: FR-017 a FR-019, FR-024 y FR-040; requisito del usuario de que el enlace se guarde solo como hash
y no aparezca en los registros.

**Alternatives considered**: el valor en la ruta o en la consulta (`?t=`) aparecería en el registro de Nginx y en
el historial del servidor; un código corto para escribir a mano (adivinable); guardar el valor pendiente en
`localStorage` (sobrevive al cierre del navegador y lo ven todas las pestañas) o en una cookie (viaja en cada
petición); dejar que las invitaciones de una administradora retirada sigan vigentes (podría volver con su propio
enlace).

## 8. Límites

**Decision**:

- **Por origen** (vista previa de invitaciones): se reutiliza `OriginLimitService` de R1, extraído a
  `packages/service-kit`. **Requisito previo: T081 corregida y probada** (la carrera por la que una petición
  recibía 429 aunque la última reserva en curso se hubiera devuelto). Hasta entonces no se extrae ni se usa en
  otro servicio. Cada servicio guarda sus contadores en su propia tabla `limite_origen`.
- **Por cuenta** (FR-041 y FR-042): tabla `organizacion.intento_limitado`, con una fila por intento (`usuario_id`,
  `accion`, `ocurrido_en`). Para que sean exactamente "las últimas 24 horas", **no se usan ventanas fijas**. Cada
  intento toma un candado de transacción por `(usuario, acción)` (`pg_advisory_xact_lock`), cuenta las filas de las
  últimas 24 horas e inserta la suya solo si hay menos de 5. El tiempo de espera que se informa es lo que falta
  para que el intento más antiguo cumpla 24 horas.
- **Orden de las comprobaciones**: 1) formato (Zod y estructura del RUC); un error aquí no cuenta. 2) Límite por
  cuenta; con el límite alcanzado se responde 429 sin mirar el RUC. 3) Unicidad del RUC.
- **Limpieza**: la tarea diaria de R1 (T076) se replica en `svc-organizations` para borrar los intentos de más de
  24 horas y las ventanas vencidas.

**Rationale**: la especificación dice "últimas 24 horas" (Assumptions). En R1, las ventanas fijas permiten el
doble del límite alrededor del cambio de ventana (R1 research §8), y aquí ese hueco serviría para sondear RUC.

**Alternatives considered**: ventanas fijas de 24 horas como en R1 (permiten 10 intentos seguidos alrededor del
cambio de ventana).

## 9. Al menos una administradora

**Decision**: retirar el acceso, cambiar un papel y salir de la empresa bloquean primero la fila de la empresa
(`SELECT ... FOR UPDATE`), cuentan las administradoras activas y solo entonces aplican el cambio, todo en la
misma transacción. Las operaciones sobre una misma empresa quedan en fila, así que dos administradoras que se
retiran a la vez no pueden dejarla sin ninguna (FR-021, SC-015).

**Crear una invitación** toma el mismo candado y vuelve a comprobar, ya con la fila bloqueada, que quien la crea
sigue siendo administradora. Cuando una administradora deja de serlo, la misma transacción cancela sus
invitaciones pendientes (FR-046). Con el candado compartido, crear y retirar no se cruzan (SC-017).

**Alternatives considered**: un disparador en PostgreSQL (es más difícil de probar y de explicar el error);
comprobar sin candado (permite la carrera).

## 10. Código compartido entre servicios

**Decision**: paquete nuevo `packages/service-kit`, con las piezas de `svc-identity` que el segundo servicio
necesita: errores RFC 9457, validación Zod, identificador de correlación, comprobación de `Origin`, registrador
con enmascarado, cifrado y huellas, reloj y límite por origen. `svc-identity` pasa a importarlas desde el paquete,
sin cambiar su comportamiento: sus pruebas deben pasar sin modificarse.

**Rationale**: la constitución prohíbe importar código de otro servicio y permite importar de `packages/`
(principio III). Copiar el código duplicaría la corrección de T081 y las futuras.

**Alternatives considered**: copiar los archivos (dos versiones que divergen).

## 11. Ubicación de la persona en `svc-identity`

**Decision**: tres columnas nuevas y opcionales en `identidad.usuario`: `pais_codigo`, `division_codigo` y
`ciudad_codigo`, validadas con `packages/geo`. El registro exige el país en el servicio. Las cuentas de R1 quedan
con `pais_codigo` vacío, y toda operación privada, salvo leer "Mi cuenta", completar la ubicación, ver los textos
legales y cerrar sesión, responde 403 `COUNTRY_REQUIRED` hasta que lo completen (FR-007). `svc-organizations`
recibe esa señal desde `/internal/sessions/verify` y aplica la misma regla.

**Rationale**: las columnas opcionales conservan las cuentas de R1. La versión anterior de la aplicación sigue
funcionando con la base nueva (constitución, flujo de desarrollo, punto 8).

**Alternatives considered**: `NOT NULL` con Ecuador por defecto (la especificación dice que no se asigna
automáticamente); una restricción `CHECK ... NOT VALID` (fallaría al actualizar otros datos de una cuenta de R1).

## 12. Nueva versión del aviso de privacidad

**Decision**: versión `0.2` del aviso, en una migración nueva de `svc-identity`. La `0.1` (migración
`20261223000600`) no se toca. Se sigue el mismo patrón que los términos `0.2`: `prisma/legal/es/privacidad-0.1.md`
conserva el texto anterior, `privacidad.md` pasa a ser la `0.2` y una prueba comprueba que coinciden con lo
migrado.

- **Registro**: muestra la `0.2`. Un registro que envía la `0.1` recibe 409 `LEGAL_DOCUMENT_NOT_CURRENT`, como con
  los términos.
- **Cuentas de R1**: la pantalla para completar el país muestra la `0.2`. `PUT /me/location` exige su
  identificador y guarda, en la misma transacción que el país, un consentimiento `INFORMADO` de esa versión.
- **Contenido nuevo**: país, provincia y ciudad, y para qué se usan; pertenencia a empresas, qué ven las demás
  personas del equipo (nombre, y el correo solo las administradoras; nunca el teléfono) y qué ve quien recibe una
  invitación (el nombre de quien invita); razón social, RUC y dirección de la empresa. Se reemplaza "No pedimos
  cédula, ..." por un texto que aclara que el RUC de una persona natural contiene su cédula y que se guarda
  cifrado.

## 13. Pantallas y estilos

**Decision**: se usan los estilos y componentes actuales de `apps/web` (Tailwind, variables de `index.css`,
`Button` de shadcn/ui, campos de texto, marca de obligatorio y errores de formulario). Los campos se mueven de
`features/account/` a `components/forms/` para compartirlos, sin cambiar su aspecto. Para las listas con búsqueda
se agregan los componentes `Command` y `Popover` de shadcn/ui, que usan `cmdk` 1.1.1 y
`@radix-ui/react-popover` 1.4.1, compatibles con React 19. La búsqueda se hace en el navegador sobre la lista de
la provincia elegida (como máximo 222 cantones), comparando sin tildes ni mayúsculas (SC-005).

**Rationale**: el diseño nuevo se integrará después, como pidió el usuario. `cmdk` y Radix implementan el patrón
de lista con búsqueda accesible por teclado (FR-035); se comprueba con axe en Playwright.

**Alternatives considered**: un componente propio (más código de accesibilidad que mantener); `<select>` nativo
(no permite buscar escribiendo en todos los navegadores).

## 14. Eventos

**Decision**: no se crea `evento_outbox`. Ningún otro servicio consume todavía hechos de organizaciones
(principio II, igual que R1 §10).

## 15. Memoria de `svc-identity`

**Decision**: el límite de `svc-identity` sube de 256 MB a 384 MB (`mem_limit` y `memswap_limit`).
`svc-organizations` empieza con 256 MB. Los dos se vuelven a medir al cierre del módulo.

**Rationale**: en la medición de R1 ([ADR 0004](../../docs/adr/0004-medicion-memoria-y-acceso.md)) el servicio
llegó a 237 MiB (93 % de 256 MiB), con un pico residente de 247 MiB, y el ADR propuso 320-384 MB. En R2 se le suma
la validación de la sesión de cada petición privada de `svc-organizations` y la entrega de nombres del equipo.
La constitución exige justificar en `plan.md` cualquier límite por encima de 256 MB; la justificación está en
plan.md, "Límites de memoria".

**Alternatives considered**: 320 MB (el extremo bajo del ADR, sin margen para la carga nueva, que no se midió);
mantener 256 MB y bajar la memoria de Argon2id (debilita el hash que fija la constitución).
