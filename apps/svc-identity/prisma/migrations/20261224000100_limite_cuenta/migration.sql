-- FR-031: límite de intentos por cuenta. Máximo 5 intentos de cambio de correo por hora y por cuenta, con cualquier
-- resultado, para que PUT /me/email no sirva para sondear qué correos están registrados (409).
-- Migración nueva: las anteriores ya se aplicaron y no se editan.

-- CreateTable
CREATE TABLE "identidad"."limite_cuenta" (
    "usuario_id" UUID NOT NULL,
    "accion" VARCHAR(20) NOT NULL,
    "ventana_inicio" TIMESTAMPTZ(6) NOT NULL,
    "cantidad" INTEGER NOT NULL,

    CONSTRAINT "limite_cuenta_pkey" PRIMARY KEY ("usuario_id","accion","ventana_inicio")
);

-- AddForeignKey
ALTER TABLE "identidad"."limite_cuenta" ADD CONSTRAINT "limite_cuenta_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "identidad"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricciones (data-model.md: limite_cuenta)
ALTER TABLE "identidad"."limite_cuenta"
  ADD CONSTRAINT "limite_cuenta_accion_ck" CHECK ("accion" IN ('CAMBIO_CORREO')),
  ADD CONSTRAINT "limite_cuenta_cantidad_ck" CHECK ("cantidad" > 0);

-- Permisos de sg_identity_app: como limite_origen, la limpieza diaria (T076) borra las ventanas vencidas.
GRANT SELECT, INSERT, UPDATE, DELETE ON "identidad"."limite_cuenta" TO sg_identity_app;
