-- R3 T408 (spec 004, "Privacidad"): lo que un negocio publica lo ve cualquiera.
-- La versión es la que sigue a la más alta que haya en la base, porque desde el panel se pudo publicar otra; y se
-- agrega la sección al texto vigente, sin perder lo que se haya escrito desde el panel. Las anteriores no se tocan.
-- Sin cambios desde el panel, el resultado es exactamente prisma/legal/es/privacidad.md.
DO $migracion$
DECLARE
  anterior record;
  nueva text;
  texto text;
  lugar integer;
  seccion constant text := $seccion$### Lo que publica un negocio

Lo que un negocio publique en el catálogo lo ve cualquiera, tenga o no cuenta: su nombre público, su logo, las
fotos, las descripciones, las condiciones y los precios. No pongas ahí datos de personas. La razón social, el RUC
y las direcciones no se publican. Queda registrado quién hace cada cambio, y el personal de SpaceGlobal ve también
los nombres públicos anteriores.
$seccion$;
BEGIN
  SELECT "version", "contenido" INTO STRICT anterior
    FROM "identidad"."documento_legal"
   WHERE "tipo" = 'PRIVACIDAD' AND "idioma" = 'es' AND "vigente_desde" <= now()
   ORDER BY "vigente_desde" DESC, "id"
   LIMIT 1;

  SELECT split_part("version", '.', 1) || '.' || (split_part("version", '.', 2)::integer + 1) INTO STRICT nueva
    FROM "identidad"."documento_legal"
   WHERE "tipo" = 'PRIVACIDAD'
   ORDER BY split_part("version", '.', 1)::integer DESC, split_part("version", '.', 2)::integer DESC
   LIMIT 1;

  texto := replace(anterior."contenido", 'Borrador ' || anterior."version", 'Borrador ' || nueva);
  lugar := position(E'\n## 2.' IN texto);
  IF lugar > 0 THEN
    texto := substr(texto, 1, lugar - 1) || E'\n' || seccion || substr(texto, lugar);
  ELSE
    texto := rtrim(texto, E'\n') || E'\n\n' || seccion;
  END IF;

  INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
  VALUES ('PRIVACIDAD', nueva, 'es', texto, true, now());
END $migracion$;
