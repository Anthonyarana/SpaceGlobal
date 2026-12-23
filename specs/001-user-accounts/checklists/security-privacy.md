# Security & Privacy Checklist: Cuentas de usuario

**Purpose**: comprobar que los requisitos de seguridad y privacidad están completos y claros
**Created**: 2026-12-23
**Feature**: [spec.md](../spec.md)

**Review Ownership**: la completa una persona del equipo. `[x]` significa que el requisito está bien escrito, no que
ya esté programado.

- [x] CHK001 ¿Cada dato personal que se pide tiene una finalidad escrita? [Spec, Datos personales]
- [x] CHK002 ¿Está claro cuántos fallos bloquean la cuenta, cuánto dura y qué reinicia el conteo? [FR-015, FR-016]
- [x] CHK003 ¿Está claro cuándo termina una sesión y qué la cierra antes? [FR-011, FR-012, FR-021]
- [x] CHK004 ¿Está definido qué puede y qué no puede revelar un mensaje de error? [FR-010]
- [x] CHK005 ¿Está claro qué se guarda de cada consentimiento? [FR-026]
- [x] CHK006 ¿Está claro que no se pide permiso de publicidad mientras no exista? [Assumptions]
- [x] CHK007 ¿Está escrito qué se registra y qué nunca debe aparecer en los registros? [FR-027]
- [x] CHK008 ¿Está aceptado el riesgo de no confirmar el correo hasta R5? [Assumptions]
- [x] CHK009 ¿Está aceptado que no se puede recuperar la contraseña hasta R5? [Assumptions]
- [x] CHK010 ¿Está claro qué falta antes de aceptar usuarios reales? [ROADMAP.md]
- [x] CHK011 ¿Está escrito que el segundo factor llega en R5, es opcional y pide un código de 6 dígitos por correo
  después de la contraseña? [Assumptions, ROADMAP.md]

## Notes

- Revisado y aprobado por Anthony Arana el 2026-12-23. Las marcas se registraron a partir de sus respuestas.
