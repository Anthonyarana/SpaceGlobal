-- R2B T301 (spec 003, FR-001, FR-002, FR-006, FR-012): permisos en la base, tres roles internos, cuentas internas y
-- su sesión de 8 horas. Solo agrega o amplía reglas; no modifica filas existentes.

-- ---------------------------------------------------------------------------------------------
-- Permisos
CREATE TABLE "identidad"."permiso" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "codigo" VARCHAR(40) NOT NULL,
  "descripcion" TEXT NOT NULL,
  CONSTRAINT "permiso_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "permiso_codigo_ck" CHECK ("codigo" ~ '^[A-Z][A-Z0-9_]*$')
);
CREATE UNIQUE INDEX "permiso_codigo_key" ON "identidad"."permiso"("codigo");

CREATE TABLE "identidad"."rol_permiso" (
  "rol_id" UUID NOT NULL,
  "permiso_id" UUID NOT NULL,
  CONSTRAINT "rol_permiso_pkey" PRIMARY KEY ("rol_id", "permiso_id"),
  CONSTRAINT "rol_permiso_rol_id_fkey" FOREIGN KEY ("rol_id")
    REFERENCES "identidad"."rol"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "rol_permiso_permiso_id_fkey" FOREIGN KEY ("permiso_id")
    REFERENCES "identidad"."permiso"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

REVOKE ALL ON "identidad"."permiso", "identidad"."rol_permiso" FROM PUBLIC;
-- Solo lectura: roles y permisos se cambian únicamente con migraciones.
GRANT SELECT ON "identidad"."permiso"     TO sg_identity_app;
GRANT SELECT ON "identidad"."rol_permiso" TO sg_identity_app;

-- ---------------------------------------------------------------------------------------------
-- Roles internos y la tabla de FR-002
INSERT INTO "identidad"."rol" ("codigo", "nombre", "nivel", "descripcion") VALUES
  ('ADMIN_GENERAL', 'Administrador general', 'OPERATIVO', 'Maneja las cuentas internas y las de clientes.'),
  ('AGENTE_PROVEEDOR', 'Agente de incorporación', 'OPERATIVO', 'Revisa los documentos de los negocios.'),
  ('GERENTE_PROVEEDOR', 'Gerente de proveedores', 'TACTICO', 'Decide sobre los negocios.');

INSERT INTO "identidad"."permiso" ("codigo", "descripcion") VALUES
  ('CUENTAS_ADMINISTRAR', 'Crear, activar y desactivar cuentas internas; dar y quitar roles.'),
  ('HISTORIAL_VER', 'Ver el historial interno.'),
  ('CLIENTES_BLOQUEAR', 'Buscar por correo, bloquear y desbloquear cuentas de clientes.'),
  ('NEGOCIOS_VER', 'Ver datos y documentos de negocios en revisión.'),
  ('DOCUMENTOS_REVISAR', 'Aceptar u observar documentos.'),
  ('NEGOCIOS_DECIDIR', 'Aprobar, rechazar, suspender y reactivar negocios.');

INSERT INTO "identidad"."rol_permiso" ("rol_id", "permiso_id")
SELECT r."id", p."id"
  FROM (VALUES
    ('ADMIN_GENERAL', 'CUENTAS_ADMINISTRAR'),
    ('ADMIN_GENERAL', 'HISTORIAL_VER'),
    ('ADMIN_GENERAL', 'CLIENTES_BLOQUEAR'),
    ('AGENTE_PROVEEDOR', 'NEGOCIOS_VER'),
    ('AGENTE_PROVEEDOR', 'DOCUMENTOS_REVISAR'),
    ('GERENTE_PROVEEDOR', 'NEGOCIOS_VER'),
    ('GERENTE_PROVEEDOR', 'NEGOCIOS_DECIDIR')
  ) AS t("rol", "permiso")
  JOIN "identidad"."rol" r ON r."codigo" = t."rol"
  JOIN "identidad"."permiso" p ON p."codigo" = t."permiso";

-- ---------------------------------------------------------------------------------------------
-- Cuentas internas: distintas de las de clientes desde que se crean (FR-006).
ALTER TABLE "identidad"."usuario"
  DROP CONSTRAINT "usuario_tipo_usuario_ck",
  ADD CONSTRAINT "usuario_tipo_usuario_ck" CHECK ("tipo_usuario" IN ('EXTERNO', 'INTERNO'));

CREATE FUNCTION "identidad"."usuario_tipo_fijo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'el tipo de una cuenta no cambia' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "usuario_tipo_fijo" BEFORE UPDATE OF "tipo_usuario" ON "identidad"."usuario"
  FOR EACH ROW WHEN (OLD."tipo_usuario" IS DISTINCT FROM NEW."tipo_usuario")
  EXECUTE FUNCTION "identidad"."usuario_tipo_fijo"();

-- CLIENTE es solo para cuentas de clientes; los demás roles, solo para internas.
CREATE FUNCTION "identidad"."usuario_rol_del_tipo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT "codigo" = 'CLIENTE' FROM "identidad"."rol" WHERE "id" = NEW."rol_id")
     IS DISTINCT FROM
     (SELECT "tipo_usuario" = 'EXTERNO' FROM "identidad"."usuario" WHERE "id" = NEW."usuario_id") THEN
    RAISE EXCEPTION 'el rol no corresponde al tipo de cuenta' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "usuario_rol_del_tipo" BEFORE INSERT OR UPDATE OF "usuario_id", "rol_id" ON "identidad"."usuario_rol"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."usuario_rol_del_tipo"();

-- ---------------------------------------------------------------------------------------------
-- Sesión: 8 horas para una cuenta interna (FR-012) y 168 para una de cliente (R1 FR-011).
ALTER TABLE "identidad"."sesion"
  DROP CONSTRAINT "sesion_expira_en_ck",
  ADD CONSTRAINT "sesion_expira_en_ck"
    CHECK ("expira_en" IN ("creada_en" + INTERVAL '168 hours', "creada_en" + INTERVAL '8 hours'));

CREATE FUNCTION "identidad"."sesion_duracion_del_tipo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."expira_en" - NEW."creada_en" IS DISTINCT FROM (
    SELECT CASE "tipo_usuario" WHEN 'INTERNO' THEN INTERVAL '8 hours' ELSE INTERVAL '168 hours' END
      FROM "identidad"."usuario" WHERE "id" = NEW."usuario_id"
  ) THEN
    RAISE EXCEPTION 'la duración de la sesión no corresponde al tipo de cuenta' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "sesion_duracion_del_tipo" BEFORE INSERT OR UPDATE OF "usuario_id", "creada_en", "expira_en"
  ON "identidad"."sesion" FOR EACH ROW EXECUTE FUNCTION "identidad"."sesion_duracion_del_tipo"();
