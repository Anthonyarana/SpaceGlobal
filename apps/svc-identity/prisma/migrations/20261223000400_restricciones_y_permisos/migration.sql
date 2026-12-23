-- T019: reglas de data-model.md que Prisma no expresa, y permisos mínimos de sg_identity_app.
-- Constitución, principio IV: PostgreSQL decide. Estas reglas se cumplen aunque el servicio falle.

-- ---------------------------------------------------------------------------------------------
-- usuario
ALTER TABLE "identidad"."usuario"
  -- Las huellas HMAC-SHA-256 miden 32 bytes; un valor distinto indica un error de programación.
  ADD CONSTRAINT "usuario_correo_indice_longitud_ck" CHECK (octet_length("correo_indice") = 32),
  -- AES-256-GCM: versión de clave + IV de 12 bytes + etiqueta de 16 bytes, como mínimo.
  ADD CONSTRAINT "usuario_nombre_cifrado_ck" CHECK (octet_length("nombre_cifrado") > 29),
  ADD CONSTRAINT "usuario_correo_cifrado_ck" CHECK (octet_length("correo_cifrado") > 29),
  ADD CONSTRAINT "usuario_telefono_cifrado_ck" CHECK ("telefono_cifrado" IS NULL OR octet_length("telefono_cifrado") > 29),
  ADD CONSTRAINT "usuario_tipo_usuario_ck" CHECK ("tipo_usuario" IN ('EXTERNO')),
  ADD CONSTRAINT "usuario_estado_ck" CHECK ("estado" IN ('ACTIVO', 'SUSPENDIDO')),
  ADD CONSTRAINT "usuario_idioma_preferido_ck" CHECK ("idioma_preferido" ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'),
  ADD CONSTRAINT "usuario_zona_horaria_ck" CHECK (length("zona_horaria") BETWEEN 1 AND 80),
  ADD CONSTRAINT "usuario_version_ck" CHECK ("version" >= 1),
  ADD CONSTRAINT "usuario_fechas_ck" CHECK ("actualizado_en" >= "creado_en");

-- ---------------------------------------------------------------------------------------------
-- credencial
ALTER TABLE "identidad"."credencial"
  ADD CONSTRAINT "credencial_algoritmo_ck" CHECK ("algoritmo" = 'argon2id'),
  ADD CONSTRAINT "credencial_hash_contrasena_ck" CHECK ("hash_contrasena" LIKE '$argon2id$%'),
  ADD CONSTRAINT "credencial_intentos_fallidos_ck" CHECK ("intentos_fallidos" BETWEEN 0 AND 5);

-- ---------------------------------------------------------------------------------------------
-- sesion
ALTER TABLE "identidad"."sesion"
  ADD CONSTRAINT "sesion_token_hash_longitud_ck" CHECK (octet_length("token_hash") = 32),
  -- 7 días exactos desde el inicio; no se prolonga (FR-011).
  ADD CONSTRAINT "sesion_expira_en_ck" CHECK ("expira_en" = "creada_en" + INTERVAL '7 days'),
  ADD CONSTRAINT "sesion_revocada_en_ck" CHECK ("revocada_en" IS NULL OR "revocada_en" >= "creada_en");

-- ---------------------------------------------------------------------------------------------
-- rol y usuario_rol
ALTER TABLE "identidad"."rol"
  ADD CONSTRAINT "rol_nivel_ck" CHECK ("nivel" IN ('OPERATIVO', 'TACTICO', 'ESTRATEGICO'));

ALTER TABLE "identidad"."usuario_rol"
  ADD CONSTRAINT "usuario_rol_pais_codigo_ck" CHECK ("pais_codigo" IS NULL OR "pais_codigo" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "usuario_rol_vigencia_ck" CHECK ("vigente_hasta" IS NULL OR "vigente_hasta" > "vigente_desde");

-- ---------------------------------------------------------------------------------------------
-- documento_legal
ALTER TABLE "identidad"."documento_legal"
  ADD CONSTRAINT "documento_legal_tipo_ck" CHECK ("tipo" IN ('TERMINOS', 'PRIVACIDAD', 'MAYORIA_EDAD')),
  ADD CONSTRAINT "documento_legal_contenido_ck" CHECK (length("contenido") > 0);

-- ---------------------------------------------------------------------------------------------
-- consentimiento
ALTER TABLE "identidad"."consentimiento"
  ADD CONSTRAINT "consentimiento_accion_ck" CHECK ("accion" IN ('ACEPTADO', 'INFORMADO'));

-- ---------------------------------------------------------------------------------------------
-- registro_actividad: códigos en mayúsculas, nunca texto libre (FR-027).
ALTER TABLE "identidad"."registro_actividad"
  ADD CONSTRAINT "registro_actividad_accion_ck" CHECK ("accion" ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT "registro_actividad_motivo_ck" CHECK ("motivo" IS NULL OR "motivo" ~ '^[A-Z][A-Z0-9_]*$');

-- ---------------------------------------------------------------------------------------------
-- limite_origen
ALTER TABLE "identidad"."limite_origen"
  ADD CONSTRAINT "limite_origen_origen_hash_longitud_ck" CHECK (octet_length("origen_hash") = 32),
  ADD CONSTRAINT "limite_origen_accion_ck" CHECK ("accion" IN ('ACCESO_FALLIDO', 'REGISTRO')),
  ADD CONSTRAINT "limite_origen_cantidad_ck" CHECK ("cantidad" > 0);

-- ---------------------------------------------------------------------------------------------
-- Permisos de sg_identity_app (data-model.md, "Permisos en PostgreSQL").
-- Se conceden tabla por tabla; nada se hereda por defecto.
REVOKE ALL ON ALL TABLES IN SCHEMA "identidad" FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA "identidad" FROM sg_identity_app;

-- Leer, insertar y modificar.
GRANT SELECT, INSERT, UPDATE ON "identidad"."usuario"     TO sg_identity_app;
GRANT SELECT, INSERT, UPDATE ON "identidad"."credencial"  TO sg_identity_app;
GRANT SELECT, INSERT, UPDATE ON "identidad"."sesion"      TO sg_identity_app;
GRANT SELECT, INSERT, UPDATE ON "identidad"."usuario_rol" TO sg_identity_app;
-- La limpieza diaria borra filas vencidas (data-model.md, "Limpieza").
GRANT SELECT, INSERT, UPDATE, DELETE ON "identidad"."limite_origen" TO sg_identity_app;

-- Los roles se crean por migración; el servicio solo los lee.
GRANT SELECT ON "identidad"."rol" TO sg_identity_app;
-- Los textos legales se publican por migración y no se modifican (FR-026).
GRANT SELECT ON "identidad"."documento_legal" TO sg_identity_app;

-- Solo se agregan filas: el servicio no puede modificar ni borrar (FR-026, FR-027).
GRANT SELECT, INSERT ON "identidad"."consentimiento"     TO sg_identity_app;
GRANT SELECT, INSERT ON "identidad"."registro_actividad" TO sg_identity_app;

-- Las tablas que agreguen migraciones futuras empiezan sin permisos para el servicio.
ALTER DEFAULT PRIVILEGES IN SCHEMA "identidad" REVOKE ALL ON TABLES FROM PUBLIC;
