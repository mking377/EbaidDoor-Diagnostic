import os
import re
import secrets
import uuid

from workers import asgi, env

os.environ["EBAIDDOOR_JWT_SECRET_KEY"] = (
    "imagekit-test-only-secret-not-used-for-auth-000000000000"
)
os.environ["EBAIDDOOR_ENVIRONMENT"] = "imagekit-test"
os.environ["EBAIDDOOR_IMAGEKIT_PRIVATE_KEY"] = (
    getattr(env, "EBAIDDOOR_IMAGEKIT_TEST_PRIVATE_KEY", "")
)

TEST_TOKEN = getattr(env, "EBAIDDOOR_IMAGEKIT_TEST_AUTH_SECRET", "")

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from app.services.imagekit import ImageKitStorage, ImageKitError

app = FastAPI(
    title="EbaidDoor ImageKit Test",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

MAX_IMAGE_SIZE = 1024 * 1024


def authorize(authorization: str | None) -> None:
    expected = f"Bearer {TEST_TOKEN}"
    if not authorization or not secrets.compare_digest(
        authorization, expected
    ):
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/")
async def health():
    return {
        "service": "ebaiddor-imagekit-test",
        "status": "ok",
        "database": "not-connected",
    }


@app.post("/upload")
async def upload_image(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    authorize(authorization)

    if file.content_type != "image/webp":
        raise HTTPException(status_code=415, detail="WebP images only")

    data = await file.read(MAX_IMAGE_SIZE + 1)

    if not data or len(data) > MAX_IMAGE_SIZE:
        raise HTTPException(status_code=413, detail="Invalid image size")

    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise HTTPException(status_code=400, detail="Invalid WebP image")

    filename = f"imagekit-test-{uuid.uuid4().hex}.webp"

    try:
        url, file_id = await ImageKitStorage().upload_product_image(
            0, filename, data
        )
    except ImageKitError:
        raise HTTPException(
            status_code=502,
            detail="Image provider upload failed",
        ) from None

    return {
        "uploaded": True,
        "url": url,
        "file_id": file_id,
        "size_bytes": len(data),
    }


@app.delete("/files/{file_id}")
async def delete_image(
    file_id: str,
    authorization: str | None = Header(default=None),
):
    authorize(authorization)

    if not re.fullmatch(r"[A-Za-z0-9_-]+", file_id):
        raise HTTPException(status_code=400, detail="Invalid file ID")

    try:
        await ImageKitStorage().delete_file(file_id)
    except ImageKitError:
        raise HTTPException(
            status_code=502,
            detail="Image provider deletion failed",
        ) from None

    return {"deleted": True, "file_id": file_id}


@app.get("/fetch-check")
async def fetch_check():
    try:
        from js import fetch
        response = await fetch("https://api.imagekit.io/v1/files")
        return {
            "fetch_ok": True,
            "http_status": response.status,
        }
    except Exception as exc:
        return {
            "fetch_ok": False,
            "error_type": type(exc).__name__,
        }


@app.get("/fetch-upload-check")
async def fetch_upload_check():
    try:
        from js import fetch, Uint8Array, Object, Headers

        boundary = "----EbaidDoorFetchDiagnostic"
        fake_image = b"RIFF0000WEBP"
        body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="probe.webp"\r\n'
            "Content-Type: image/webp\r\n\r\n"
        ).encode() + fake_image + (
            f"\r\n--{boundary}--\r\n"
        ).encode()

        headers = Headers.new()
        headers.set("Authorization", "Basic dGVzdDo=")
        headers.set("Content-Type", f"multipart/form-data; boundary={boundary}")

        options = Object.new()
        options.method = "POST"
        options.headers = headers
        options.body = Uint8Array.new(body)

        response = await fetch(
            "https://upload.imagekit.io/api/v1/files/upload",
            options,
        )

        return {
            "fetch_ok": True,
            "http_status": response.status,
        }
    except Exception as exc:
        return {
            "fetch_ok": False,
            "error_type": type(exc).__name__,
        }


Default = asgi.entrypoint(app)
