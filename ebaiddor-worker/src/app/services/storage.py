from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import settings


MAX_IMAGE_BYTES = 1024 * 1024


@dataclass(frozen=True)
class StoredImage:
    storage_key: str
    content_type: str
    size_bytes: int
    width: int
    height: int
    data: bytes


class LocalImageStorage:
    """Optimized local storage for product images."""

    def __init__(self, persist: bool = True) -> None:
        self.persist = persist
        self.root = Path(settings.media_root).resolve()
        if self.persist:
            self.root.mkdir(parents=True, exist_ok=True)

    def save_product_image(self, product_id: int, content: bytes) -> StoredImage:
        if not content:
            raise ValueError("Image file is empty")

        try:
            with Image.open(BytesIO(content)) as source:
                source.verify()

            with Image.open(BytesIO(content)) as source:
                if source.format not in {"JPEG", "PNG", "WEBP"}:
                    raise ValueError("Only JPEG, PNG, and WEBP images are allowed")

                image = ImageOps.exif_transpose(source)
                image.load()

                width, height = image.size
                if width < 1 or height < 1 or width * height > 25_000_000:
                    raise ValueError("Image dimensions are not allowed")

                has_alpha = (
                    image.mode in {"RGBA", "LA"}
                    or "transparency" in image.info
                )
                image = image.convert("RGBA" if has_alpha else "RGB")

        except ValueError:
            raise
        except (
            UnidentifiedImageError,
            OSError,
            Image.DecompressionBombError,
        ):
            raise ValueError("Uploaded file is not a valid image") from None

        original_width, original_height = image.size
        max_dimension = 1600
        if max(original_width, original_height) > max_dimension:
            scale = max_dimension / max(original_width, original_height)
            image = image.resize(
                (
                    max(1, round(original_width * scale)),
                    max(1, round(original_height * scale)),
                ),
                Image.Resampling.LANCZOS,
            )

        optimized = None
        for dimension in (1600, 1400, 1200, 1000, 800):
            candidate = image.copy()
            if max(candidate.size) > dimension:
                candidate.thumbnail(
                    (dimension, dimension),
                    Image.Resampling.LANCZOS,
                )

            for quality in (86, 82, 78, 74, 70):
                output = BytesIO()
                candidate.save(
                    output,
                    format="WEBP",
                    quality=quality,
                    method=6,
                )
                data = output.getvalue()

                if optimized is None or len(data) < len(optimized[0]):
                    optimized = (data, candidate.size)

                if len(data) <= MAX_IMAGE_BYTES:
                    optimized = (data, candidate.size)
                    break

            if optimized and len(optimized[0]) <= MAX_IMAGE_BYTES:
                break

        if not optimized or len(optimized[0]) > MAX_IMAGE_BYTES:
            raise ValueError(
                "تعذر ضغط الصورة إلى 1 ميجابايت. اختر صورة أبسط أو أقل تفاصيل."
            )

        data, (final_width, final_height) = optimized
        filename = f"{uuid4().hex}.webp"
        storage_key = f"products/{product_id}/{filename}"

        destination = (self.root / storage_key).resolve()
        if self.root not in destination.parents:
            raise ValueError("Invalid storage path")

        if self.persist:
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)

        return StoredImage(
            storage_key=storage_key,
            content_type="image/webp",
            size_bytes=len(data),
            width=final_width,
            height=final_height,
            data=data,
        )

    def delete(self, storage_key: str) -> None:
        if not self.persist:
            return

        destination = (self.root / storage_key).resolve()

        if self.root not in destination.parents:
            raise ValueError("Invalid storage path")

        if destination.is_file():
            destination.unlink()

    def public_url(self, storage_key: str) -> str:
        prefix = settings.media_url_prefix.rstrip("/")
        return f"{prefix}/{storage_key}"
