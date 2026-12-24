# ADR 0003: Cifrado de los datos personales en el servicio

- **Estado**: aceptada
- **Fecha**: 2026-12-23 (registrada el 2026-12-24, T074)
- **Contexto de origen**: `research.md` §6; `spec.md` FR-024 y FR-025; constitución, principios V y IX

## Contexto

Quien obtenga solo una copia de los datos almacenados no debe poder leer el nombre, el correo ni el teléfono
(FR-025). Pero el correo debe poder buscarse y ser único sin distinguir mayúsculas (FR-002).

## Decisión

- **Cifrado**: AES-256-GCM en `svc-identity`, con un valor aleatorio por dato y el número de versión de la clave
  guardado junto al dato. Columnas `nombre_cifrado`, `correo_cifrado` y `telefono_cifrado`. Cada dato se cifra
  ligado a su columna (datos asociados), así no se puede mover un valor cifrado de una columna a otra.
- **Huella del correo**: HMAC-SHA-256 con otra clave, sobre el correo sin espacios y en minúsculas
  (`correo_indice`, único). Permite buscar y exigir unicidad sin guardar el correo legible.
- **Huella de la dirección de red**: HMAC-SHA-256 con una tercera clave, para los límites por origen.
- **Claves**: en archivos secretos fuera de la base y de Git (`.secrets/` en local, `/run/secrets` en los
  contenedores). La base nunca ve las claves.
- **Contraseñas**: no se cifran, se derivan con Argon2id (ver [ADR 0002](0002-login-propio.md)).

## Consecuencias

- El mismo correo cifrado dos veces da resultados distintos; la búsqueda usa la huella.
- **No se puede buscar por parte del nombre** ni ordenar por nombre en la base.
- **Si se pierden las claves, los datos no se recuperan.** Las claves necesitan su propio respaldo, separado del de
  la base (T079, pendiente).
- **Rotación**: el formato guarda la versión de la clave, pero no existe todavía un procedimiento ni una
  herramienta para volver a cifrar con una clave nueva. Pendiente antes de aceptar usuarios reales.
- La huella del correo con clave impide adivinar correos probando, pero quien tenga la clave de huellas y la base
  sí podría comprobar si un correo concreto existe.

## Alternativas consideradas

- **`pgcrypto`**: la clave viajaría a la base de datos en cada consulta.
- **Cifrar solo el disco**: no protege una copia de la base hecha desde PostgreSQL.
- **Hash simple del correo**: se puede revertir probando correos conocidos.
