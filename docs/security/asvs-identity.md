# Revisión OWASP ASVS, nivel 1: svc-identity y pantallas de cuenta

- **Fecha**: 2026-12-24 (T073) · **Código revisado**: rama `001-user-accounts`, commit `9c2482b` y el cierre (T076)
- **Estándar**: OWASP ASVS 5.0, nivel 1, en los capítulos que tocan este módulo. Se citan los números de control
  solo cuando ya figuraban en el proyecto (plan.md); el resto se describe con palabras propias. **Antes de usar esta
  revisión como evidencia, hay que contrastar cada fila con el texto oficial de ASVS 5.0.**
- **Quién y cómo**: revisión propia del equipo de desarrollo, leyendo el código, las pruebas y la configuración,
  y ejecutando las pruebas automáticas. **No es una auditoría independiente ni incluye pruebas de penetración.**
- **Resultado**: el módulo **no está listo para usuarios reales.** Lo implementado cumple la mayoría de los
  controles de autenticación y sesiones, pero hay faltas en comunicaciones con la base, gestión de claves,
  conservación de datos, avisos a la persona y disponibilidad. Se detallan en "Lo que no se cumple".

Estados: **Cumple** (implementado y con prueba automática), **Parcial** (implementado en parte, o sin poder
verificarlo en el entorno real), **No cumple**, **No aplica**.

## Resumen

| Capítulo | Cumple | Parcial | No cumple |
|---|---|---|---|
| Codificación, inyección y validación | 4 | 0 | 0 |
| Frontend web y cookies | 4 | 0 | 0 |
| API | 3 | 0 | 0 |
| Autenticación | 8 | 2 | 3 |
| Sesiones | 6 | 0 | 2 |
| Autorización | 2 | 0 | 0 |
| Criptografía y secretos | 3 | 1 | 2 |
| Comunicaciones | 1 | 1 | 1 |
| Protección de datos y privacidad | 3 | 1 | 2 |
| Registro, errores y configuración | 4 | 1 | 1 |
| Dependencias y proceso | 2 | 1 | 0 |

## Lo que no se cumple

Por orden de gravedad. Ninguna de estas faltas está maquillada como "aceptada" si no lo dice spec.md o plan.md.

| # | Falta | Gravedad | Evidencia | Qué falta |
|---|---|---|---|---|
| 1 | **La conexión del servicio a PostgreSQL no va cifrada en el entorno probado.** `DB_SSL` vale `false` por defecto en `compose.yaml`. En la VM real la base está en otra máquina (VM 3): sin TLS, contraseñas de la base y datos cifrados viajarían por la red. | Alta | `compose.yaml`, `x-db-env` | Configurar y probar TLS hacia la VM 3 (T078, no empezado) |
| 2 | **Sin procedimiento de rotación ni de respaldo de las claves** de cifrado y de huellas. El formato guarda la versión de la clave, pero no hay herramienta para volver a cifrar. Si se pierden, los datos no se recuperan. | Alta | ADR 0003; no existe código de rotación | Herramienta de rotación y guía de respaldo (T079, no empezado) |
| 3 | **Sin aviso a la persona cuando cambian su contraseña o su correo**, ni al correo anterior. Quien tenga la sesión y la contraseña puede cambiar el correo sin que la dueña se entere. | Alta | No hay envío de correos | Avisos por correo (R5) |
| 4 | **Bloquear la cuenta de otra persona es fácil**: 5 contraseñas equivocadas con su correo la bloquean 15 minutos, y se puede repetir. El límite por origen frena a un solo origen, no a muchos. | Media | FR-015; `lockout.int-spec.ts` | Decidir una mitigación (p. ej., bloqueo solo para el origen que falla, o retraso creciente) |
| 5 | **La memoria del servicio llegó al 93 % de su límite** en carga sostenida, sin intercambio: puede terminar por falta de memoria (disponibilidad). | Media | ADR 0004 | Decidir entre limitar el montón, bajar a 3 cálculos o subir el límite (T078) |
| 6 | **La dirección de red y el agente de usuario se guardan sin cifrar** en `sesion` (`ip`, `agente_usuario`). FR-025 solo exige cifrar nombre, correo y teléfono, pero son datos personales. | Media | `sesion.ip` es `inet` | Cifrarlos o guardar solo una huella, y fijar su conservación |
| 7 | **Sin plazo de conservación** para `sesion` y `registro_actividad`: crecen sin límite. | Media | `docs/database/identidad.md` | Definirlo antes de aceptar usuarios reales (principio IX, regla 10) |
| 8 | **Sin comprobación de contraseñas filtradas** (6.2.12, nivel 2): solo una lista local de 5000 comunes. | Media | `common-passwords.data.ts` | Antes de aceptar usuarios reales (plan.md) |
| 9 | **Sin cierre por inactividad** (7.3.1): la sesión dura 7 días aunque no se use. | Media | FR-011 | Antes de aceptar usuarios reales (plan.md) |
| 10 | **No se pueden ver ni cerrar una a una las sesiones abiertas** (7.4.5 y 7.5.2). Solo el cambio de contraseña cierra las demás. | Baja | — | Con CU-O-002 (plan.md) |
| 11 | **Sin segundo factor** (6.3.3, nivel 2 o superior). | Baja en nivel 1 | — | R5, opcional por correo (excepción aceptada en plan.md) |
| 12 | **Sin recuperación de contraseña**: quien la olvida pierde el acceso. | Baja (disponibilidad) | spec.md, supuestos | R5 |
| 13 | **El registro revela si un correo ya existe** (409), limitado a 10 registros por hora y origen. | Baja | spec.md, supuesto aceptado | Avisar por correo en lugar de responder 409 (R5) |
| 14 | **Sin vigilancia ni alertas**: muchos fallos, bloqueos o 429 no avisan a nadie. | Baja | No hay monitoreo | `infrastructure/monitoring` (R3) |
| 15 | **El correo no se confirma**: se puede crear una cuenta con el correo de otra persona. | Baja | spec.md, supuesto aceptado | R5; no admitir usuarios reales antes |
| 16 | **Los límites por origen se llevan en parte en memoria**: con varias instancias, una podría responder 429 de más. El tope de fallos no se relaja. | Baja | research.md §8 | Revisar si se despliega más de una instancia |
| 17 | **La integración continua nunca se ha ejecutado**: el repositorio no tiene remoto. Las comprobaciones (lint, tipos, pruebas, `pnpm audit`, revisión de dependencias) se ejecutaron en local. | Baja | `.github/workflows/ci.yml` | Publicar el repositorio y ver pasar CI |

## Detalle por capítulo

### Codificación, inyección y validación

| Control | Estado | Evidencia |
|---|---|---|
| Consultas parametrizadas; ninguna concatena datos de la petición | Cumple | Prisma y `$queryRaw` con plantillas parametrizadas |
| Validación estricta de cada entrada, con lista de campos permitidos | Cumple | Esquemas Zod `strictObject` compartidos (`packages/contracts`); pruebas de 400 con campos extra |
| Los textos legales se muestran como texto, nunca como HTML | Cumple | `legal-text.tsx`; prueba "muestra el texto sin interpretar HTML" |
| Tamaño máximo de petición | Cumple | 16 KB en el servicio, 64 KB en el gateway |

### Frontend web y cookies

| Control | Estado | Evidencia |
|---|---|---|
| Cookie de sesión con `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` | Cumple | `session-cookie.ts`; `sessions.int-spec.ts` |
| Protección contra peticiones de otro sitio: `Origin` obligatorio en toda operación que cambia datos | Cumple | `origin.guard.ts`; pruebas 403 sin `Origin` |
| Cabeceras: CSP estricta sin `unsafe-inline`, HSTS, `nosniff`, `frame-ancestors 'none'`, COOP, CORP | Cumple | `nginx.conf`; `smoke.spec.ts` |
| Redirección tras entrar solo a rutas del sitio, también tras normalizar `.` y `..` | Cumple | `safeReturnPath`; pruebas unitarias y e2e |

### API

| Control | Estado | Evidencia |
|---|---|---|
| Errores con formato uniforme (RFC 9457), sin datos personales ni detalles internos | Cumple | `problem.filter.ts` |
| Respuestas con datos propios marcadas `Cache-Control: no-store` | Cumple | Controladores; pruebas |
| Límites de frecuencia en las operaciones de abuso evidente (registro, acceso, cambio de correo) | Cumple | FR-017 y FR-031; `origin-limit.int-spec.ts`, `email-change-limit.int-spec.ts` |

### Autenticación

| Control | Estado | Evidencia |
|---|---|---|
| Contraseñas de 12 a 128 caracteres, cualquier carácter, sin reglas de composición | Cumple | FR-003; pruebas con espacios y emojis |
| Rechazo de contraseñas comunes y de las que contienen el nombre de la plataforma | Cumple | FR-004; lista de 5000 |
| Se puede pegar y mostrar la contraseña; admite gestores | Cumple | FR-030; e2e |
| Almacenamiento con Argon2id y sal distinta | Cumple | ADR 0002; `crypto.spec.ts` |
| Respuesta idéntica para correo inexistente, contraseña equivocada, cuenta suspendida o bloqueada, con el mismo cálculo | Cumple | `sessions.enumeration.int-spec.ts` |
| Bloqueo tras 5 fallos seguidos, también con peticiones simultáneas | Cumple | `lockout.int-spec.ts`, `lockout.concurrency.int-spec.ts` |
| Cambiar correo o contraseña exige la contraseña actual, y cuenta para el bloqueo | Cumple | FR-020; `me.int-spec.ts` |
| Dos cambios de contraseña simultáneos: solo uno tiene éxito | Cumple | `me.int-spec.ts` |
| La respuesta del registro no revela si un correo existe | No cumple | Falta 13 (supuesto aceptado) |
| Contraseñas filtradas | No cumple | Falta 8 (nivel 2) |
| Aviso al cambiar datos de autenticación | No cumple | Falta 3 |
| Resistencia a que otra persona bloquee la cuenta | Parcial | Falta 4 |
| Tiempo de Argon2id medido en el equipo real | Parcial | Medido en el equipo de desarrollo, no en la VM 1 (ADR 0004) |

### Sesiones

| Control | Estado | Evidencia |
|---|---|---|
| Valor de sesión aleatorio de 256 bits; en la base solo su SHA-256 | Cumple | `session.service.ts`; `session.spec.ts` |
| Sesión nueva en cada acceso; nunca se reutiliza un valor | Cumple | `sessions.int-spec.ts` |
| Vencimiento absoluto a los 7 días, sin prolongarse con el uso | Cumple | `sessions.int-spec.ts` con reloj controlado |
| Cerrar sesión la invalida en el servidor de inmediato, también si se copió la cookie | Cumple | `sessions.int-spec.ts`; `login.spec.ts` |
| Cambiar la contraseña cierra las demás sesiones | Cumple | `me.int-spec.ts`; `account.spec.ts` |
| Varias sesiones independientes por persona | Cumple | FR-013 |
| Cierre por inactividad | No cumple | Falta 9 |
| Ver y cerrar sesiones una a una | No cumple | Falta 10 |

### Autorización

| Control | Estado | Evidencia |
|---|---|---|
| Cada operación actúa solo sobre la cuenta de la sesión; no se puede indicar otra | Cumple | FR-023; `me.int-spec.ts`, aislamiento |
| Nadie elige su rol al registrarse | Cumple | FR-008; `accounts.create.int-spec.ts` |

### Criptografía y secretos

| Control | Estado | Evidencia |
|---|---|---|
| Datos personales con AES-256-GCM, valor aleatorio y datos asociados por columna | Cumple | ADR 0003; `crypto.spec.ts` |
| Huellas con clave (HMAC-SHA-256) para correo y dirección de red | Cumple | ADR 0003 |
| Secretos fuera de Git y de las imágenes | Cumple | `.gitignore`; `/run/secrets` |
| Gestión de secretos en producción | Parcial | Solo hay el generador local; despliegue pendiente (T078) |
| Rotación de claves | No cumple | Falta 2 |
| Respaldo de claves | No cumple | Falta 2 |

### Comunicaciones

| Control | Estado | Evidencia |
|---|---|---|
| TLS 1.2 o 1.3 hacia el navegador; HTTP redirige a HTTPS | Cumple | `nginx.conf` |
| Certificado público y válido | Parcial | En local, certificado propio; el de la VM se configura en T078 |
| TLS entre el servicio y PostgreSQL | No cumple | Falta 1 |

### Protección de datos y privacidad

| Control | Estado | Evidencia |
|---|---|---|
| Nombre, correo y teléfono ilegibles en una copia de la base y en los registros | Cumple | FR-025; `privacy.int-spec.ts` |
| Aviso de privacidad mostrado antes de registrarse y versión guardada | Cumple | FR-006; `accounts.create.int-spec.ts` |
| La persona ve y corrige sus datos y sus consentimientos | Cumple | FR-018, FR-019; `me.int-spec.ts` |
| Textos legales revisados profesionalmente | Parcial | Siguen siendo borradores (0.1 y 0.2) |
| Dirección de red y agente de usuario cifrados | No cumple | Falta 6 |
| Plazo de conservación definido | No cumple | Falta 7 |

### Registro, errores y configuración

| Control | Estado | Evidencia |
|---|---|---|
| Registro de actividad de accesos, fallos, bloqueos, cierres y cambios, con correlación | Cumple | FR-027 |
| El registro de actividad no se puede modificar ni borrar desde el servicio | Cumple | Permisos `INSERT, SELECT` (T019) |
| Los registros técnicos enmascaran datos personales y secretos | Cumple | `mask.ts`; `logging.spec.ts` |
| El servicio no revela su tecnología (`X-Powered-By`, versión de Nginx) | Cumple | `bootstrap.ts`; `server_tokens off` |
| Contenedor sin privilegios, sistema de archivos de solo lectura, sin capacidades | Parcial | `compose.yaml` local; falta el despliegue real |
| Alertas sobre eventos de seguridad | No cumple | Falta 14 |

### Dependencias y proceso

| Control | Estado | Evidencia |
|---|---|---|
| Versiones fijadas y archivo de bloqueo | Cumple | `pnpm-lock.yaml`, `--frozen-lockfile` |
| Sin vulnerabilidades conocidas altas en producción | Cumple | `pnpm audit --prod --audit-level high`: "No known vulnerabilities found" (2026-12-24, local) |
| Comprobaciones automáticas en cada cambio | Parcial | Definidas en CI, nunca ejecutadas (falta 17) |

## Cómo se comprobó

- Pruebas: unitarias (Vitest), de integración con PostgreSQL real (Testcontainers) y e2e con accesibilidad
  (Playwright + axe), todas en verde el 2026-12-24.
- `pnpm audit --prod --audit-level high` en local.
- Lectura de `nginx.conf`, `compose.yaml`, `bootstrap.ts`, los servicios de cuentas y sesiones y las migraciones.
- Medición de memoria y tiempo: ADR 0004.
