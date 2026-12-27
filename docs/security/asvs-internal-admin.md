# Revisión OWASP ASVS 5.0.0 nivel 1: administración interna y verificación (R2B)

- **Fecha**: 2026-12-27
- **Alcance**: el panel interno, sus rutas en `svc-identity` y `svc-organizations`, y los documentos de verificación.
- **Quién y cómo**: la escribió quien programó la fase 6, sobre el código y las pruebas. **No es una auditoría
  independiente** ni se contrastó requisito por requisito con el texto oficial.
- **Estados**: Cumple · Parcial · No aplica.

| Capítulo | Estado | Qué se comprobó |
|---|---|---|
| V1 Codificación e inyección | Cumple | Consultas con Prisma y parámetros; React escapa la salida |
| V2 Validación y lógica | Cumple | Esquemas Zod estrictos; versiones para no pisar cambios; nadie cambia su propia cuenta |
| V3 Frontend | Cumple | Las cabeceras del gateway de R1; el enlace de activación no se guarda en el navegador |
| V4 API | Cumple | `Origin` obligatorio en lo que cambia datos; sin permiso, 404 |
| V5 Archivos | Parcial | Tipo por contenido, 5 MB, cifrados, nombre interno, descarga sin ejecutarse. **Sin análisis antivirus** |
| V6 Autenticación | Parcial | Reglas de contraseña y bloqueo de R1; enlace de un solo uso de 48 horas. **Sin segundo factor** para el personal |
| V7 Sesiones | Cumple | Sesión del personal más corta; desactivar o bloquear revoca las sesiones |
| V8 Autorización | Cumple | Permisos leídos en cada petición (ADR 0008); la búsqueda de clientes no alcanza cuentas internas |
| V9 y V10 Tokens autocontenidos y OAuth | No aplica | No se usan |
| V11 Criptografía | Cumple | AES-256-GCM en documentos, motivos y observaciones; claves en `/run/secrets` |
| V12 Comunicación | Parcial | Como en [asvs-organizations.md](./asvs-organizations.md): sin TLS dentro de Docker |
| V13 Configuración | Cumple | Secretos por archivo; contenedores sin root |
| V14 Protección de datos | Parcial | El historial no entrega correos, enlaces ni motivos; la búsqueda no guarda el correo. Sin plazo de conservación |
| V15 Código y dependencias | Parcial | Como en asvs-organizations.md: sin integración continua ejecutada |
| V16 Registros y errores | Parcial | Toda acción interna queda anotada, también las consultas; solo inserción. No se envía a otro equipo |

## Pendiente

| Tema | Cuándo se resuelve |
|---|---|
| Segundo factor para cuentas internas | R5 (correos), antes de usuarios reales |
| Análisis antivirus de los documentos | Antes de usuarios reales |
| Rotación de la clave de los documentos | Antes de usuarios reales |
| Aviso por correo al bloquear una cuenta | R5 |
| Plazo de conservación del historial | Antes de usuarios reales |
| Revisión independiente y contraste con el texto oficial | Antes de usuarios reales |
