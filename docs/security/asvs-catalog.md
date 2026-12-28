# Revisión OWASP ASVS 5.0.0 nivel 1: catálogo y horarios (R3)

- **Fecha**: 2026-12-28
- **Alcance**: `svc-catalog`, `svc-reservations` (horarios y bloqueos), el catálogo público y sus pantallas.
- **Quién y cómo**: revisión del propio equipo sobre el código y las pruebas. **No es una auditoría independiente.** Se
  revisó por capítulo; falta contrastar requisito por requisito con el texto oficial.
- **Estados**: Cumple · Parcial · Pendiente · No aplica. Solo "Cumple" lo que se comprobó en el código.

| Capítulo | Estado | Qué se comprobó (dónde) |
|---|---|---|
| V1 Codificación e inyección | Cumple | Consultas con Prisma y parámetros; React escapa nombres, títulos y descripciones |
| V2 Validación y lógica | Cumple | Esquemas Zod en las entradas (`packages/contracts`); `version` contra cambios a la vez; límites de consultas y de subidas en Nginx |
| V3 Frontend | Cumple | CSP, HSTS y `nosniff` (`apps/gateway/nginx.conf`); `Origin` obligatorio en lo que cambia datos (`OriginGuard` en los dos servicios) |
| V4 API | Cumple | Cuerpo máximo 64 kB (5 MB solo en subir logo o foto); rutas internas por el puerto 3001 con token propio por servicio |
| V5 Archivos | Cumple | Solo JPG y PNG, mirando el contenido; tope de píxeles antes de abrir; se vuelve a codificar a WebP y no se guarda el original ni sus metadatos; el nombre del archivo es un id propio (`images/image.ts`) |
| V6 y V7 Autenticación y sesiones | No aplica aquí | La hace `svc-identity`; cada petición privada valida la sesión (`session.guard.ts`) |
| V8 Autorización | Cumple | Papel y verificación se preguntan en cada petición; quien no es del negocio recibe 404 (`company-access.guard.ts`, `resources/access`) |
| V9 y V10 | No aplica | No se usan |
| V11 Criptografía | No aplica | No se guardan datos secretos: lo del catálogo es para publicar |
| V12 Comunicación | Parcial | TLS hacia la persona. Dentro de Docker, HTTP sin TLS |
| V13 Configuración | Cumple | Secretos por archivo; contenedores sin root, de solo lectura y sin capacidades; roles de base sin DDL |
| V14 Protección de datos | Parcial | El catálogo público no lleva dirección, razón social, RUC ni personas (recorrido `r3-journey.spec.ts`); respuestas `no-store` |
| V15 Código y dependencias | Parcial | Igual que en R2: la integración continua no se ha ejecutado |
| V16 Registros y errores | Parcial | Errores sin detalles internos; historial y `registro_cambio` de solo inserción. Los registros no salen del equipo |
| V17 WebRTC | No aplica | No se usa |

## Pendiente

| Tema | Motivo | Cuándo se resuelve |
|---|---|---|
| Contraste requisito por requisito y revisión independiente | Esta revisión es propia | Antes de usuarios reales |
| Tokens internos fijos y sin TLS entre servicios | Un solo equipo | Antes de usuarios reales o al separar servicios |
| Una foto ya vista se puede reutilizar hasta 5 minutos en ese navegador | `Cache-Control: private, max-age=300`; tras suspender un negocio, la oferta desaparece a la siguiente consulta, pero su foto guardada no | Aceptado (plan.md, "Fotos") |
| Las fotos no se revisan antes de publicarse | No hay moderación en R3 | R3B, antes de usuarios reales (`ROADMAP.md`) |
| Plazo de conservación del historial y de `registro_cambio` | Sin definir: crecen sin límite | Antes de usuarios reales |
