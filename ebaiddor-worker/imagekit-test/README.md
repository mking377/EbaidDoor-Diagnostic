# EbaidDoor ImageKit Test Environment

Permanent isolated environment for ImageKit integration tests.

## Cloudflare Worker

Name: ebaiddor-imagekit-test

Wrangler config: ../wrangler.imagekit-test.jsonc

Python entry: ../src/imagekit_test_entry.py

## Isolation

- No Hyperdrive binding.
- No Neon database connection.
- Does not import the production FastAPI application.
- Uses the existing ImageKit service implementation.
- Uses a dedicated ImageKit test private key.
- Requires a separate test authorization token.
- Uploads test images under the ImageKit folder /products/0.
- Maximum upload size: 1 MB.
- WebP only.

## Required Cloudflare secrets

- EBAIDDOOR_IMAGEKIT_PRIVATE_KEY
- EBAIDDOOR_IMAGEKIT_TEST_TOKEN

Never store secret values in this directory or commit them.

## Endpoints

- GET / : health check
- POST /upload : authenticated WebP upload
- DELETE /files/{file_id} : authenticated deletion

## Safety

This Worker must remain separate from the production Worker.
Never add the production Hyperdrive binding.
Use a dedicated ImageKit test key.
Do not deploy or change production as part of these tests.

## Runtime

Run commands from the ebaiddor-worker project root and explicitly
pass --config wrangler.imagekit-test.jsonc.

The test environment is retained for future integration tests.
