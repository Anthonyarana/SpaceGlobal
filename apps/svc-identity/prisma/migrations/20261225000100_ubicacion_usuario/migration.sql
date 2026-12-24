-- R2 T143: ubicación de la persona (data-model.md, identidad.usuario). Columnas opcionales: las cuentas de R1 se
-- conservan y completan su país al entrar (FR-007). No modifica filas. Los permisos de la tabla ya las cubren.
ALTER TABLE "identidad"."usuario"
  ADD COLUMN "pais_codigo" CHAR(2),
  ADD COLUMN "division_codigo" VARCHAR(8),
  ADD COLUMN "ciudad_codigo" VARCHAR(8);

ALTER TABLE "identidad"."usuario"
  ADD CONSTRAINT "usuario_division_con_pais_ck" CHECK ("division_codigo" IS NULL OR "pais_codigo" IS NOT NULL),
  ADD CONSTRAINT "usuario_ciudad_con_division_ck" CHECK ("ciudad_codigo" IS NULL OR "division_codigo" IS NOT NULL);
