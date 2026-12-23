from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.api.routes.health import router as health_router
from app.api.routes.auth import router as auth_router
from app.api.routes.categories import router as categories_router
from app.api.routes.products import router as products_router
from app.api.routes.inventory import router as inventory_router
from app.api.routes.cart import router as cart_router
from app.api.routes.brands import router as brands_router
from app.api.routes.variants import router as variants_router
from app.api.routes.orders import router as orders_router

settings.media_root.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="EbaidDoor Single-Seller E-Commerce API",
)

app.mount(
    settings.media_url_prefix,
    StaticFiles(directory=str(settings.media_root)),
    name="media",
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


@app.get("/")
def root():
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "message": "Welcome to EbaidDoor API",
    }
