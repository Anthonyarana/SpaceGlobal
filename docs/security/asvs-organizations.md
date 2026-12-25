# Revisión OWASP ASVS 5.0.0 nivel 1: organizaciones (R2)

- **Fecha**: 2026-12-25
- **Alcance**: `svc-organizations`, la API interna de `svc-identity` que usa y las pantallas de negocios e
  invitaciones.
- **Quién y cómo**: revisión del propio equipo sobre el código y las pruebas. **No es una auditoría
  independiente.** Se revisó por capítulo; falta contrastar requisito por requisito con el texto oficial.
- **Estados**: Cumple · Parcial · Pendiente · No aplica. Solo "Cumple" lo que se comprobó en el código.

| Capítulo | Estado | Qué se comprobó (dónde) |
|---|---|---|
| V1 Codificación e inyección | Cumple | Consultas con Prisma y parámetros; React escapa la salida |
| V2 Validación y lógica | Cumple | Esquemas Zod estrictos en toda entrada con cuerpo (`packages/contracts`); límites por cuenta y origen; candado de fila para "al menos una administradora"; invitación de un solo uso |
| V3 Frontend | Cumple | CSP, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy` (`apps/gateway/nginx.conf`); `Origin` obligatorio en lo que cambia datos (`OriginGuard`); el valor del enlace solo en `sessionStorage` |
| V4 API | Cumple | Cuerpo máximo 16 kB; rutas internas solo por el puerto 3001 (`internal-listener.ts`); errores sin detalles internos |
| V5 Archivos | No aplica | El módulo no recibe archivos |
| V6 Autenticación | No aplica | La hace `svc-identity` (ver [asvs-identity.md](./asvs-identity.md)) |
| V7 Sesiones | Cumple | La sesión se valida en identidad en cada petición privada; si identidad no responde, 503 (`session.guard.ts`) |
| V8 Autorización | Cumple | Pertenencia y papel se leen en cada petición; quien no pertenece recibe 404 (`membership.guard.ts`); establecimientos, miembros e invitaciones se buscan junto con su negocio |
| V9 y V10 Tokens autocontenidos y OAuth | No aplica | No se usan |
| V11 Criptografía | Cumple | RUC, razón social y direcciones con AES-256-GCM; RUC único por HMAC; invitación de 256 bits guardada como SHA-256; claves propias en `/run/secrets` |
| V12 Comunicación | Parcial | TLS 1.2/1.3 hacia la persona. Dentro de Docker, HTTP sin TLS; el TLS hacia la VM de la base no está probado |
| V13 Configuración | Cumple | Secretos por archivo y validados al arrancar; contenedor sin root, solo lectura y sin capacidades; rol de base sin DDL |
| V14 Protección de datos | Parcial | Respuestas con datos llevan `Cache-Control: no-store`; un miembro no recibe correos del equipo. Sin plazo de conservación (ver Pendiente) |
| V15 Código y dependencias | Parcial | `pnpm audit` definido en `ci.yml`, que nunca se ha ejecutado: el repositorio no tiene remoto. No hay plazos escritos para corregir vulnerabilidades |
| V16 Registros y errores | Parcial | Datos sensibles enmascarados (`config/logging.ts`); prueba de que el enlace no se registra; actividad de solo inserción. Los registros no se envían a otro equipo |
| V17 WebRTC | No aplica | No se usa |

## Pendiente (incluye lo de nivel 2 ya conocido)

| Tema | Motivo | Fecha y cuándo se resuelve |
|---|---|---|
| Contraste requisito por requisito y revisión independiente | Esta revisión es propia y por capítulo | 2026-12-25 · antes de usuarios reales |
| Token estático entre servicios, sin TLS mutuo | Un solo equipo en esta etapa | 2026-12-25 · antes de usuarios reales o al separar servicios |
| TLS hacia la base en VM 3 | Depende de las máquinas virtuales (T078 de R1, T222) | 2026-12-25 · con el despliegue |
| Rotación de claves de cifrado | No hay herramienta para volver a cifrar (ADR 0003) | 2026-12-25 · antes de usuarios reales |
| Límite por origen en varias instancias | Exacto solo con una | 2026-12-25 · al escalar |
| Plazo de conservación de `registro_actividad`, invitaciones terminadas y miembros que salieron; tampoco se puede eliminar un negocio | Sin definir, como la falta 7 de R1: crecen sin límite | 2026-12-25 · antes de usuarios reales |
| Integración continua | Definida, pero sin ejecutar: falta publicar el repositorio | 2026-12-25 · al publicarlo |
| Plazos para dependencias vulnerables | No están escritos | 2026-12-25 · antes de usuarios reales |
| Envío de registros fuera del equipo | No hay sistema central | 2026-12-25 · con la observabilidad |
