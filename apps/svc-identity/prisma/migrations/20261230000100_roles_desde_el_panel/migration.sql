-- R2B fase 3B (spec 003, FR-033 a FR-037): crear y cambiar roles desde el panel.

ALTER TABLE "identidad"."rol"
  ADD COLUMN "activo" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- Permisos reservados al administrador general: con cualquiera de los dos se podría tomar el control (FR-035).
ALTER TABLE "identidad"."permiso" ADD COLUMN "reservado" BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE "identidad"."permiso" SET "reservado" = TRUE WHERE "codigo" = 'CUENTAS_ADMINISTRAR';
INSERT INTO "identidad"."permiso" ("codigo", "descripcion", "reservado")
VALUES ('ROLES_ADMINISTRAR', 'Crear, cambiar y desactivar roles.', TRUE);
INSERT INTO "identidad"."rol_permiso" ("rol_id", "permiso_id")
SELECT r."id", p."id" FROM "identidad"."rol" r, "identidad"."permiso" p
 WHERE r."codigo" = 'ADMIN_GENERAL' AND p."codigo" = 'ROLES_ADMINISTRAR';

-- El servicio crea y cambia roles y sus permisos; nunca borra un rol ni cambia su código.
GRANT INSERT ON "identidad"."rol" TO sg_identity_app;
GRANT UPDATE ("nombre", "nivel", "descripcion", "activo", "version") ON "identidad"."rol" TO sg_identity_app;
GRANT INSERT, DELETE ON "identidad"."rol_permiso" TO sg_identity_app;

-- Estas reglas valen para cualquiera que escriba en la base. Una migración futura que deba cambiar los permisos del
-- administrador general tiene que desactivar "rol_permiso_protegido" mientras lo hace.
CREATE FUNCTION "identidad"."rol_protegido"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'un rol no se borra' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."codigo" IN ('ADMIN_GENERAL', 'CLIENTE') THEN
    RAISE EXCEPTION 'ese rol no se cambia ni se desactiva' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."codigo" IS DISTINCT FROM OLD."codigo" THEN
    RAISE EXCEPTION 'el código de un rol no cambia' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rol_protegido" BEFORE UPDATE OR DELETE ON "identidad"."rol"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."rol_protegido"();

-- Nombre único sin distinguir mayúsculas. Con un disparador y un candado, no con un índice de expresión, que Prisma no
-- puede declarar.
CREATE FUNCTION "identidad"."rol_nombre_unico"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('identidad.rol.nombre'));
  IF EXISTS (SELECT 1 FROM "identidad"."rol" WHERE lower("nombre") = lower(NEW."nombre") AND "id" <> NEW."id") THEN
    RAISE EXCEPTION 'ya hay un rol con ese nombre' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rol_nombre_unico" BEFORE INSERT OR UPDATE OF "nombre" ON "identidad"."rol"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."rol_nombre_unico"();

CREATE FUNCTION "identidad"."rol_permiso_protegido"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fila "identidad"."rol_permiso"%ROWTYPE;
  codigo_rol TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    fila := OLD;
    SELECT "codigo" INTO codigo_rol FROM "identidad"."rol" WHERE "id" = fila."rol_id";
    IF codigo_rol IN ('ADMIN_GENERAL', 'CLIENTE') THEN
      RAISE EXCEPTION 'los permisos de ese rol no se cambian' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  SELECT "codigo" INTO codigo_rol FROM "identidad"."rol" WHERE "id" = NEW."rol_id";
  IF codigo_rol IN ('ADMIN_GENERAL', 'CLIENTE') THEN
    RAISE EXCEPTION 'los permisos de ese rol no se cambian' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT "reservado" FROM "identidad"."permiso" WHERE "id" = NEW."permiso_id") THEN
    RAISE EXCEPTION 'ese permiso es solo del administrador general' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "rol_permiso_protegido" BEFORE INSERT OR UPDATE OR DELETE ON "identidad"."rol_permiso"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."rol_permiso_protegido"();

-- Un rol desactivado no se asigna a nadie más. Quien ya lo tiene lo conserva hasta que se le quite.
CREATE FUNCTION "identidad"."usuario_rol_activo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (SELECT "activo" FROM "identidad"."rol" WHERE "id" = NEW."rol_id") THEN
    RAISE EXCEPTION 'el rol está desactivado' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "usuario_rol_activo" BEFORE INSERT OR UPDATE OF "rol_id" ON "identidad"."usuario_rol"
  FOR EACH ROW EXECUTE FUNCTION "identidad"."usuario_rol_activo"();
