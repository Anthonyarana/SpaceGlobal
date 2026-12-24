# Research: Cuentas de usuario

Versiones consultadas en el registro de npm el 2026-12-23.

## 1. Versiones

**Decision**: Node.js 24 LTS, TypeScript 6.0.x, NestJS 12.7, Prisma 7.10.1, PostgreSQL 17, Zod 4.6, Nx 24.1,
pnpm 12.30, React 19.3, Vite 8.4, Vitest 5.1.

**Rationale**:

- **TypeScript 6 y no 7**: Nx 24 y `typescript-eslint` 8 todavía no aceptan la versión 7.
- **Prisma 7.10.1 y no 8**: `prisma` ya publicó la 8.0.1, pero `@prisma/client` y `@prisma/adapter-pg` siguen
  en la 7.10.1. Las tres piezas deben coincidir.
- **Node.js 24**: tiene soporte hasta abril de 2028 y todas las librerías elegidas lo admiten.
- **PostgreSQL 17**: es la versión que ya funciona en la VM 3.

**Alternatives considered**: las últimas versiones de todo; se descartó por las incompatibilidades anteriores.

## 2. Validación de entradas

**Decision**: esquemas Zod en `packages/contracts` y una pieza propia y pequeña de NestJS que los aplica.

**Rationale**: `nestjs-zod` 5.6 declara compatibilidad solo hasta NestJS 11. La pieza propia es corta y los
mismos esquemas sirven para los formularios de React.

**Alternatives considered**: `nestjs-zod` (incompatible); `class-validator` (obliga a duplicar las reglas).

## 3. Contraseñas

**Decision**: Argon2id con 19 MiB de memoria, 2 iteraciones y paralelismo 1, mediante `argon2` 0.45. Máximo 4
cálculos simultáneos por servicio.

**Rationale**: es una configuración mínima recomendada por OWASP. El límite de 4 evita superar los 256 MB del
servicio (unos 76 MiB como máximo para este cálculo). Se debe medir el tiempo en la VM 1.

**Alternatives considered**: bcrypt (limita la entrada a 72 bytes); más memoria por cálculo (arriesga el límite
del servicio).

## 4. Contraseñas comunes

**Decision**: lista local de al menos 3000 contraseñas comunes de 12 o más caracteres, más las que contengan
"spaceglobal" y variantes.

**Rationale**: funciona sin Internet y cumple el requisito 6.2.4 de ASVS.

**Alternatives considered**: consultar un servicio de contraseñas filtradas. Es más completo, pero agrega una
dependencia externa. Queda anotado como excepción en `plan.md`.

## 5. Sesiones

**Decision**: valor aleatorio de 256 bits en una cookie `__Host-sg_session` (`HttpOnly`, `Secure`,
`SameSite=Lax`). En la base se guarda solo su hash SHA-256.

**Rationale**: permite cerrar una sesión de inmediato, JavaScript no puede leer la cookie y una copia de la
base no sirve para entrar. En cada operación que cambia datos se comprueba además el encabezado `Origin`.

**Alternatives considered**: JWT (sigue siendo válido después de cerrar sesión, salvo que se lleve una lista de
anulados); guardar el valor en `localStorage` (cualquier script de la página podría robarlo).

## 6. Cifrado de datos personales

**Decision**: AES-256-GCM en el servicio, con un valor aleatorio por dato y número de versión de la clave. El
correo tiene además una huella HMAC-SHA-256, con otra clave, para buscarlo y exigir que sea único.

**Rationale**: el mismo correo cifrado dos veces da resultados distintos; sin la huella no se podría buscar.
La huella usa clave porque un hash simple de un correo se puede adivinar probando correos.

**Consequence**: no se puede buscar por parte del nombre. Las claves van en archivos secretos fuera de la base
y necesitan su propio respaldo: **si se pierden, los datos no se recuperan**.

**Alternatives considered**: `pgcrypto` (la clave viajaría a la base de datos); cifrar solo el disco (no protege
una copia de la base).

## 7. Bloqueo de la cuenta

**Decision**: el intento se cuenta en PostgreSQL **antes** de verificar la contraseña. El quinto
fija el bloqueo. El contador vuelve a cero con un acceso correcto.

**Rationale**: si se contara después, muchas peticiones simultáneas podrían probar contraseñas antes de que el
contador subiera. Con un correo inexistente se hace un cálculo equivalente, para que el tiempo no lo delate.

**Alternatives considered**: contar después de verificar (permite la carrera descrita).

## 8. Límite por origen

**Decision**: contador por ventana de tiempo en PostgreSQL. La dirección de red se guarda como huella.

**Rationale**: Redis entra en R3. PostgreSQL basta para este volumen y conserva los contadores si el servicio
se reinicia. Nginx reemplaza `X-Forwarded-For` con la dirección real, para que el cliente no pueda falsearla.

**Alternatives considered**: `@nestjs/throttler` en memoria (se pierde al reiniciar y no distingue los accesos
fallidos); Redis (todavía innecesario).

**Accesos fallidos (T062)**: el intento se reserva antes de comprobar la contraseña y se devuelve si el acceso
resulta correcto, así el tope se mantiene con peticiones simultáneas y un acceso correcto no cuenta. El tope sigue
siendo estricto: un hueco solo aparece cuando una reserva se devuelve de verdad. Si el cupo está lleno:

- **Con accesos de ese origen en curso** (contados en la memoria del servicio), se espera en una cola, por orden de
  llegada. No se consulta la base mientras tanto: cada reserva devuelta despierta al primero de la cola. Muchas
  personas que entran bien a la vez desde la misma dirección (una oficina) no reciben 429 por las reservas de las
  demás: 100 a la vez entran todas.
- **Sin accesos en curso**, nada va a liberar el cupo: 429 enseguida. Además, el servicio recuerda que esa ventana
  está llena y las siguientes peticiones de ese origen reciben 429 sin consultar la base. Antes, cada petición
  bloqueada consultaba la base durante 2 s, y 400 a la vez ocupaban las conexiones de los demás.
- **Los 2 s se cuentan sin progreso**, no en total: la espera termina si pasan 2 s sin que se devuelva ninguna
  reserva de ese origen. Con un tope total de 2 s no entraban 100 accesos correctos a la vez, porque el cálculo de
  contraseñas (4 a la vez) tarda más que eso en atenderlos a todos (medido: 60 de 100). Es una decisión de
  2026-12-24 que cambia la de "máximo 2 segundos" en total.

Consecuencia: con los 20 fallos de la ventana ya usados, desde ese origen tampoco se puede entrar con la
contraseña correcta hasta la ventana siguiente.

**Limitación de varias instancias**: los accesos en curso y las ventanas llenas se recuerdan en cada instancia. Con
una sola instancia (VM 1) es exacto. Con varias, una instancia podría responder 429 mientras otra todavía tiene
accesos en curso de ese origen que liberarían el cupo. El tope de fallos no se relaja en ningún caso.

**Límite por cuenta (FR-031)**: tabla `limite_cuenta`, con el mismo mecanismo de ventanas fijas. El cambio de correo
admite 5 intentos por hora y por cuenta con cualquier resultado, para que el 409 de "correo ya registrado" no sirva
para sondear correos. Se cuenta antes de comprobar nada, y con el límite alcanzado se responde 429 sin revelar si el
correo existe. Es por cuenta, no por sesión: entrar de nuevo no lo reinicia.

**Limitación conocida**: las ventanas son fijas, alineadas a múltiplos de su duración (por ejemplo, de 10:00 a
11:00), no deslizantes. Alrededor del cambio de ventana un mismo origen puede llegar hasta el doble del límite en
un lapso igual a la ventana: 10 registros a las 10:59 y otros 10 a las 11:00 suman 20 en un minuto; igual con
20 + 20 accesos fallidos alrededor del cambio de una ventana de 15 minutos. Se acepta porque el límite por origen
es una defensa secundaria: el bloqueo por cuenta (§7) sigue impidiendo más de 5 intentos por cuenta, y el doble
sigue siendo un volumen bajo. Si hiciera falta un tope estricto, se puede cambiar a ventana deslizante (sumar la
ventana anterior ponderada por el tiempo que se solapa) sin cambiar la tabla.

## 9. Registro de actividad

**Decision**: tabla propia en `identidad`, en la que el servicio solo puede insertar y leer.

**Rationale**: `svc-governance`, dueño de la auditoría global, todavía no existe. Cuando exista recibirá estos
hechos mediante eventos.

## 10. Eventos

**Decision**: no se crean `evento_outbox` ni `evento_inbox` en este módulo.

**Rationale**: ningún servicio consume eventos todavía (principio II). Se agregan con el primer consumidor.

## 11. Aplicación web

**Decision**: React como archivos estáticos servidos por el mismo Nginx que recibe la API.

**Rationale**: la web y la API comparten dirección, así que no hace falta CORS y la cookie funciona sin
permisos especiales. Además ahorra memoria en la VM 1.
