BEGIN;

DROP INDEX IF EXISTS ux_product_images_external_file_id;

ALTER TABLE product_images
DROP COLUMN IF EXISTS external_file_id;

ALTER TABLE product_images
DROP COLUMN IF EXISTS external_url;

COMMIT;
