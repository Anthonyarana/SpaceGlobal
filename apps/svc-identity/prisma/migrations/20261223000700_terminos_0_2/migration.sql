-- Publica la versión 0.2 de los términos del servicio en español (FR-005, FR-026).
-- Cambio: la sección 1 describe lo que se alquila en SpaceGlobal 360 (espacios, equipos, mobiliario, personal y
-- servicios en horarios ociosos) en lugar de "espacios para eventos".
-- La versión 0.1 (migración 20261223000600) no se modifica: queda registrada para quienes ya la aceptaron. Desde
-- vigente_desde, GET /legal-documents devuelve la 0.2 y un registro que envía la 0.1 recibe 409
-- LEGAL_DOCUMENT_NOT_CURRENT. El aviso de privacidad y la declaración de mayoría de edad no cambian.
-- Fuente: prisma/legal/es/terminos.md. La prueba src/consents/legal-texts.spec.ts comprueba que coinciden.

INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
VALUES ('TERMINOS', '0.2', 'es', $texto$# Términos del servicio de SpaceGlobal 360

**Borrador 0.2, pendiente de revisión legal profesional.** Este texto no es definitivo y puede cambiar antes de
que el servicio acepte usuarios reales.

## 1. Qué es SpaceGlobal 360

SpaceGlobal 360 es una plataforma en línea para alquilar espacios, equipos, mobiliario, personal y servicios en
sus horarios ociosos, es decir, cuando quien los ofrece no los está usando. Permite encontrarlos, contratarlos y
ofrecerlos.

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
$texto$, true, '2026-12-23T22:00:00Z');
