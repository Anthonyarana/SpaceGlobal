# Revisión OWASP ASVS 5.0.0 nivel 2: reservaciones y pago simulado (R4)

- **Fecha**: 2026-12-30
- **Alcance**: `svc-reservations`, `svc-finance`, los avisos entre servicios (Redis) y las pantallas para reservar.
- **Quién y cómo**: revisión del propio equipo sobre el código y las pruebas. **No es una auditoría independiente.** Se
  revisó por capítulo; falta contrastar requisito por requisito con el texto oficial, así que no se afirma que el nivel 2
  esté cumplido.
- **Estados**: Cumple · Parcial · Pendiente · No aplica. Solo "Cumple" lo que se comprobó en el código.

| Capítulo | Estado | Qué se comprobó (dónde) |
|---|---|---|
| V1 Codificación e inyección | Cumple | Consultas con Prisma y parámetros; React escapa nombres, títulos y condiciones |
| V2 Validación y lógica | Cumple | Esquemas Zod estrictos (`packages/contracts`); el total lo calcula el servidor; la base impide el cruce de reservas; un solo guardado por persona, 10 por hora y 10 pagos rechazados por guardado; repetir un pago no duplica (`booking-concurrency` y `payment.int-spec.ts`) |
| V3 Frontend | Cumple | CSP, HSTS y `nosniff` (`apps/gateway/nginx.conf`); `Origin` obligatorio en lo que cambia datos (`origin.guard.ts`) |
| V4 API | Cumple | Cuerpo limitado; rutas internas por el puerto 3001 con token propio; `svc-finance` no tiene ruta en el gateway |
| V5 Archivos | No aplica | No se suben archivos |
| V6 y V7 Autenticación y sesiones | No aplica aquí | La hace `svc-identity`; cada petición privada valida la sesión |
| V8 Autorización | Cumple | Papel, permiso y suspensión se preguntan en cada petición; lo ajeno responde 404 (`privacy`, `on-behalf` y `received.int-spec.ts`) |
| V9 y V10 | No aplica | No se usan |
| V11 Criptografía | No aplica | No se piden tarjetas ni se guardan datos secretos |
| V12 Comunicación | Parcial | TLS hacia la persona. Dentro de Docker, HTTP y Redis sin TLS |
| V13 Configuración | Cumple | Secretos por archivo; contenedores sin root, de solo lectura y sin capacidades; roles de base sin DDL y con permisos por columna |
| V14 Protección de datos | Cumple | La dirección exacta solo con reserva confirmada; nombre y correo se piden a identidad cada vez y no se guardan; respuestas `no-store` (`privacy.int-spec.ts`) |
| V15 Código y dependencias | Parcial | La integración continua no se ha ejecutado |
| V16 Registros y errores | Parcial | Sin nombres, correos ni direcciones en los registros (`privacy.int-spec.ts`); historial de solo inserción. Los registros no salen del equipo |
| V17 WebRTC | No aplica | No se usa |

## Pendiente

| Tema | Motivo | Cuándo se resuelve |
|---|---|---|
| Contraste requisito por requisito del nivel 2 y revisión independiente | Esta revisión es propia | Antes de usuarios reales |
| Tokens internos fijos y sin TLS entre servicios, Redis incluido | Un solo equipo | Antes de usuarios reales o al separar servicios |
| Sin límite de consultas por dirección en `/api/reservations/` | Hay topes por persona para guardar y pagar; las lecturas piden sesión | Antes de usuarios reales |
| El pago es simulado | R4 no cobra dinero | Al integrar una pasarela real |
| Plazo de conservación de reservas e historial | Sin definir: crecen sin límite | Antes de usuarios reales |
