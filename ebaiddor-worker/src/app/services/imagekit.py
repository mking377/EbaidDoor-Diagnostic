from __future__ import annotations

import base64
import logging


from app.core.config import settings


logger = logging.getLogger(__name__)


class ImageKitError(Exception):
    """Safe ImageKit operation error."""


def _js_options(value: dict):
    from js import Object
    from pyodide.ffi import to_js

    return to_js(value, dict_converter=Object.fromEntries)


class ImageKitStorage:
    UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload"
    API_URL = "https://api.imagekit.io/v1/files"

    def __init__(self) -> None:
        key = settings.imagekit_private_key
        if not key:
            raise ImageKitError("Image storage is not configured")

        encoded = base64.b64encode(f"{key}:".encode()).decode()
        self.authorization = f"Basic {encoded}"

    async def upload_product_image(
        self,
        product_id: int,
        filename: str,
        data: bytes,
        content_type: str,
    ) -> tuple[str, str]:
        try:
            from js import Blob, FormData, Uint8Array, fetch
            from pyodide.ffi import to_js

            form = FormData.new()

            form.append("fileName", filename)
            form.append("folder", f"/products/{product_id}")
            form.append("useUniqueFileName", "true")

            binary = Uint8Array.new(data)
            blob = Blob.new(
                to_js([binary]),
                _js_options({"type": content_type}),
            )
            form.append("file", blob, filename)

            response = await fetch(
                self.UPLOAD_URL,
                _js_options({
                    "method": "POST",
                    "headers": {
                        "Authorization": self.authorization,
                    },
                    "body": form,
                }),
            )

            if not response.ok:
                logger.warning(
                    "ImageKit upload rejected: http_status=%s",
                    response.status,
                )
                raise ImageKitError("Image provider rejected upload")

            result = await response.json()
            url = result.url
            file_id = result.fileId

            if not isinstance(url, str) or not url.startswith("https://"):
                raise ImageKitError("Image provider returned an invalid URL")

            if not isinstance(file_id, str) or not file_id:
                raise ImageKitError("Image provider returned an invalid file ID")

            return url, file_id

        except ImageKitError:
            raise
        except Exception as exc:
            logger.warning(
                "ImageKit upload failed: exception_type=%s",
                type(exc).__name__,
            )
            raise ImageKitError(
                "Could not upload image to image provider"
            ) from None

    async def delete_file(self, file_id: str) -> None:
        try:
            from js import fetch

            response = await fetch(
                f"{self.API_URL}/{file_id}",
                _js_options({
                    "method": "DELETE",
                    "headers": {
                        "Authorization": self.authorization,
                    },
                }),
            )

            if response.status == 404:
                return

            if not response.ok:
                logger.warning(
                    "ImageKit deletion rejected: http_status=%s",
                    response.status,
                )
                raise ImageKitError("Image provider rejected deletion")

        except ImageKitError:
            raise
        except Exception as exc:
            logger.warning(
                "ImageKit deletion failed: exception_type=%s",
                type(exc).__name__,
            )
            raise ImageKitError(
                "Could not delete image from image provider"
            ) from None
