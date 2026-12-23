-- T041: publica los borradores de los textos legales en español (FR-005, FR-006, FR-026).
-- Fuente: prisma/legal/es/*.md. Un texto publicado no se modifica: para cambiarlo se crea otra versión con
-- otra migración. es_borrador = true hasta la revisión legal profesional (principio IX, regla 12).
-- La prueba src/consents/legal-texts.spec.ts comprueba que este archivo coincide con los .md.

INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
VALUES ('TERMINOS', '0.1', 'es', $texto$# Términos del servicio de SpaceGlobal 360

**Borrador 0.1, pendiente de revisión legal profesional.** Este texto no es definitivo y puede cambiar antes de
que el servicio acepte usuarios reales.

## 1. Qué es SpaceGlobal 360

SpaceGlobal 360 es una plataforma en línea que permite encontrar, contratar y ofrecer espacios para eventos.

## 2. Quién puede crear una cuenta

Solo pueden crear una cuenta las personas que tengan 18 años o más. Al registrarte declaras que cumples esta
condición. La plataforma no la verifica con documentos.

## 3. Tu cuenta

- Cada cuenta es personal. Debes usar un correo propio y una contraseña que no uses en otros servicios.
- Eres responsable de lo que se haga con tu cuenta mientras tu sesión esté abierta. Cierra la sesión cuando uses
  un equipo compartido.
- Por ahora la plataforma no confirma el correo. Hasta que lo haga, la cuenta figura como "correo sin
  confirmar".
- Si hay 5 intentos fallidos seguidos de inicio de sesión, el acceso a la cuenta se bloquea durante 15 minutos.

## 4. Uso aceptable

No está permitido:

- usar la cuenta de otra persona o registrarse con un correo ajeno;
- intentar acceder a datos de otras personas;
- intentar adivinar contraseñas o sobrecargar el servicio;
- publicar información falsa o ilegal.

La plataforma puede suspender una cuenta que incumpla estas reglas.

## 5. Tus datos

El tratamiento de tus datos personales se explica en el aviso de privacidad, que se te muestra antes de crear
la cuenta. Puedes ver y corregir tus datos desde "Mi cuenta".

## 6. Cambios en estos términos

Si estos términos cambian, se publicará una versión nueva con su fecha. La versión que aceptaste queda
registrada en tu cuenta.

## 7. Pendiente de completar antes de aceptar usuarios reales

- Datos del responsable del servicio y forma de contacto.
- Condiciones de contratación, pagos y cancelaciones.
- Ley aplicable y forma de resolver controversias.
$texto$, true, '2026-12-23T00:00:00Z');

INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
VALUES ('PRIVACIDAD', '0.1', 'es', $texto$# Aviso de privacidad de SpaceGlobal 360

**Borrador 0.1, pendiente de revisión legal profesional.** Este texto no es definitivo y puede cambiar antes de
que el servicio acepte usuarios reales. Se toma como referencia la Ley Orgánica de Protección de Datos
Personales del Ecuador.

## 1. Qué datos pedimos y para qué

| Dato | Obligatorio | Para qué se usa |
|---|---|---|
| Nombre completo | Sí | Identificarte en tus contrataciones |
| Correo | Sí | Iniciar sesión y, más adelante, enviarte avisos |
| Teléfono | No | Contactarte durante una contratación |
| Idioma y zona horaria | Sí, con valor inicial | Mostrarte textos, fechas y horas correctamente |
| Dirección de red y dispositivo | Se registran automáticamente | Detectar accesos indebidos a tu cuenta |

No pedimos cédula, fecha de nacimiento, dirección ni datos de pago.

## 2. Cómo protegemos tus datos

- Tu nombre, correo y teléfono se guardan cifrados.
- Tu contraseña nunca se guarda: solo se guarda un valor derivado de ella que no permite recuperarla, ni
  siquiera a quienes administran el servicio.
- Los registros técnicos del servicio no contienen tus datos personales legibles.
- Queda constancia de los hechos importantes de tu cuenta: su creación, los accesos, los bloqueos y los cambios
  de datos.

## 3. Con quién se comparten

Tus datos no se venden ni se usan para publicidad. Por ahora la plataforma no envía publicidad y, si algún día
lo hace, te pedirá permiso por separado.

## 4. Tus derechos

- Puedes ver y corregir tus datos desde "Mi cuenta".
- Puedes consultar qué textos aceptaste o se te mostraron, con su versión y fecha.
- La descarga y la eliminación de tus datos estarán disponibles antes de que el servicio acepte usuarios reales.

## 5. Constancia de este aviso

Al crear tu cuenta se registra que este aviso se te mostró, con su versión y la fecha.

## 6. Pendiente de completar antes de aceptar usuarios reales

- Datos del responsable del tratamiento y del delegado de protección de datos, si corresponde.
- Plazo de conservación de cada tipo de dato.
- Procedimiento ante una filtración de datos.
- Canal para ejercer tus derechos.
$texto$, true, '2026-12-23T00:00:00Z');

INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
VALUES ('MAYORIA_EDAD', '0.1', 'es', $texto$# Declaración de mayoría de edad

**Borrador 0.1, pendiente de revisión legal profesional.**

Declaro que tengo 18 años o más. Entiendo que SpaceGlobal 360 solo admite cuentas de personas mayores de edad y
que esta declaración queda registrada en mi cuenta con su fecha.
$texto$, true, '2026-12-23T00:00:00Z');
