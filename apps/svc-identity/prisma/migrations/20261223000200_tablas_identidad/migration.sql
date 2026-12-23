-- T011 a T018: tablas del esquema identidad (data-model.md). Generado con:
--   prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script
-- Las restricciones CHECK y los permisos por tabla están en 20261223000400_restricciones_y_permisos.

-- CreateTable
CREATE TABLE "identidad"."usuario" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "nombre_cifrado" BYTEA NOT NULL,
    "correo_cifrado" BYTEA NOT NULL,
    "correo_indice" BYTEA NOT NULL,
    "telefono_cifrado" BYTEA,
    "correo_confirmado_en" TIMESTAMPTZ(6),
    "tipo_usuario" VARCHAR(20) NOT NULL DEFAULT 'EXTERNO',
    "idioma_preferido" VARCHAR(35) NOT NULL DEFAULT 'es-EC',
    "zona_horaria" VARCHAR(80) NOT NULL DEFAULT 'America/Guayaquil',
    "estado" VARCHAR(24) NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."credencial" (
    "usuario_id" UUID NOT NULL,
    "hash_contrasena" VARCHAR(255) NOT NULL,
    "algoritmo" VARCHAR(20) NOT NULL DEFAULT 'argon2id',
    "intentos_fallidos" SMALLINT NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMPTZ(6),
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credencial_pkey" PRIMARY KEY ("usuario_id")
);

-- CreateTable
CREATE TABLE "identidad"."sesion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "creada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_en" TIMESTAMPTZ(6) NOT NULL,
    "ip" INET,
    "agente_usuario" VARCHAR(255),
    "revocada_en" TIMESTAMPTZ(6),

    CONSTRAINT "sesion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."rol" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "nivel" VARCHAR(12) NOT NULL,
    "descripcion" TEXT,

    CONSTRAINT "rol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."usuario_rol" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "rol_id" UUID NOT NULL,
    "organizacion_id" UUID,
    "pais_codigo" CHAR(2),
    "region_codigo" VARCHAR(10),
    "vigente_desde" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vigente_hasta" TIMESTAMPTZ(6),
    "asignado_por" UUID NOT NULL,

    CONSTRAINT "usuario_rol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."documento_legal" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tipo" VARCHAR(20) NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "idioma" VARCHAR(35) NOT NULL,
    "contenido" TEXT NOT NULL,
    "es_borrador" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "documento_legal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."consentimiento" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "accion" VARCHAR(12) NOT NULL,
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consentimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."registro_actividad" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "usuario_id" UUID,
    "actor_id" UUID,
    "accion" VARCHAR(40) NOT NULL,
    "motivo" VARCHAR(80),
    "campos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "correlacion_id" UUID NOT NULL,
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registro_actividad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identidad"."limite_origen" (
    "origen_hash" BYTEA NOT NULL,
    "accion" VARCHAR(20) NOT NULL,
    "ventana_inicio" TIMESTAMPTZ(6) NOT NULL,
    "cantidad" INTEGER NOT NULL,

    CONSTRAINT "limite_origen_pkey" PRIMARY KEY ("origen_hash","accion","ventana_inicio")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuario_correo_indice_key" ON "identidad"."usuario"("correo_indice");

-- CreateIndex
CREATE UNIQUE INDEX "sesion_token_hash_key" ON "identidad"."sesion"("token_hash");

-- CreateIndex
CREATE INDEX "sesion_usuario_id_idx" ON "identidad"."sesion"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "rol_codigo_key" ON "identidad"."rol"("codigo");

-- CreateIndex
CREATE INDEX "usuario_rol_usuario_id_idx" ON "identidad"."usuario_rol"("usuario_id");

-- CreateIndex
CREATE INDEX "usuario_rol_rol_id_idx" ON "identidad"."usuario_rol"("rol_id");

-- CreateIndex
CREATE UNIQUE INDEX "documento_legal_tipo_version_idioma_key" ON "identidad"."documento_legal"("tipo", "version", "idioma");

-- CreateIndex
CREATE INDEX "consentimiento_usuario_id_ocurrido_en_idx" ON "identidad"."consentimiento"("usuario_id", "ocurrido_en");

-- CreateIndex
CREATE INDEX "consentimiento_documento_id_idx" ON "identidad"."consentimiento"("documento_id");

-- CreateIndex
CREATE INDEX "registro_actividad_usuario_id_ocurrido_en_idx" ON "identidad"."registro_actividad"("usuario_id", "ocurrido_en");

-- AddForeignKey
ALTER TABLE "identidad"."credencial" ADD CONSTRAINT "credencial_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."sesion" ADD CONSTRAINT "sesion_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."usuario_rol" ADD CONSTRAINT "usuario_rol_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."usuario_rol" ADD CONSTRAINT "usuario_rol_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "identidad"."rol"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."consentimiento" ADD CONSTRAINT "consentimiento_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."consentimiento" ADD CONSTRAINT "consentimiento_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "identidad"."documento_legal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identidad"."registro_actividad" ADD CONSTRAINT "registro_actividad_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

