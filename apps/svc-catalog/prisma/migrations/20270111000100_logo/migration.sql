-- R3 T412 (spec 004, FR-034): logo del negocio. Un negocio puede tener logo antes de elegir su nombre público.
-- La columna guarda el id de los archivos del volumen de fotos; los permisos de la tabla no cambian.
ALTER TABLE "catalogo"."perfil_publico" ALTER COLUMN "nombre_publico" DROP NOT NULL;
ALTER TABLE "catalogo"."perfil_publico" ADD COLUMN "logo_id" uuid;
