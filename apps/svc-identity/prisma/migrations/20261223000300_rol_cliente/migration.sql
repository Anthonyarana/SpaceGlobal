-- T014: único rol de este módulo (data-model.md, "rol"; FR-008).
-- Cada cuenta nueva recibe un usuario_rol con este rol, sin organización, país ni región.
INSERT INTO "identidad"."rol" ("codigo", "nombre", "nivel", "descripcion")
VALUES ('CLIENTE', 'Cliente', 'OPERATIVO', 'Persona que contrata u ofrece espacios con una cuenta propia.')
ON CONFLICT ("codigo") DO NOTHING;
