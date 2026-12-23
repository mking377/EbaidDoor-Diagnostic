from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from sqlalchemy import select

from app.core.config import settings
from app.db.models import ProductImage
from app.db.session import SessionLocal
from app.api.routes.health import router as health_router
from app.api.routes.auth import router as auth_router
from app.api.routes.categories import router as categories_router
from app.api.routes.products import router as products_router
from app.api.routes.inventory import router as inventory_router
from app.api.routes.cart import router as cart_router
from app.api.routes.brands import router as brands_router
from app.api.routes.variants import router as variants_router
from app.api.routes.orders import router as orders_router

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="EbaidDoor Single-Seller E-Commerce API",
)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(categories_router)
app.include_router(products_router)
app.include_router(inventory_router)
app.include_router(brands_router)
app.include_router(cart_router)
app.include_router(orders_router)
app.include_router(variants_router)


@app.get("/media/{storage_key:path}")
def get_product_media(storage_key: str):
    relative = Path(storage_key)
    if not storage_key or relative.is_absolute() or ".." in relative.parts:
        raise HTTPException(status_code=404, detail="Media not found")

    db = SessionLocal()
    try:
        image = db.scalar(
            select(ProductImage).where(ProductImage.storage_key == storage_key)
        )
        if image is not None and image.image_data is not None:
            return Response(
                content=image.image_data,
                media_type=image.content_type,
                headers={"Cache-Control": "public, max-age=31536000, immutable"},
            )
    finally:
        db.close()

    media_root = Path(settings.media_root).resolve()
    candidate = (media_root / relative).resolve()
    if media_root not in candidate.parents or not candidate.is_file():
        raise HTTPException(status_code=404, detail="Media not found")
    return FileResponse(candidate)


@app.get("/")
def root():
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "message": "Welcome to EbaidDoor API",
    }
