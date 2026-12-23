BEGIN;

ALTER TABLE product_images
ADD COLUMN IF NOT EXISTS external_url VARCHAR(1000);

ALTER TABLE product_images
ADD COLUMN IF NOT EXISTS external_file_id VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS
ux_product_images_external_file_id
ON product_images (external_file_id)
WHERE external_file_id IS NOT NULL;

COMMIT;
