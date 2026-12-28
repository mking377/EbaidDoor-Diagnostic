from html import escape
import logging
import re
import unicodedata
from urllib.parse import quote

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.db.models import Product, Category
from app.db.session import get_db

router = APIRouter(tags=["Google Merchant"])
logger = logging.getLogger(__name__)

SITE_URL = "https://frontend.ebaiddoor.workers.dev"
BACKEND_URL = "https://ebaiddor-worker.ebaiddoor.workers.dev"


def _text(value) -> str:
    return escape(str(value or ""), quote=True)


def _url_part(value: str) -> str:
    value = unicodedata.normalize("NFKC", value or "")
    value = re.sub(r"[\u064b-\u065f\u0670]", "", value)
    value = value.strip().lower()
    value = re.sub(r"[^\w\u0600-\u06ff]+", "-", value, flags=re.UNICODE)
    return value.strip("-")


def _product_path(product: Product, categories: list[Category]) -> str:
    by_id = {category.id: category for category in categories}
    parts = []
    visited = set()
    current = by_id.get(product.category_id)

    while current and current.id not in visited:
        visited.add(current.id)
        part = _url_part(current.name)
        if part:
            parts.insert(0, part)
        current = by_id.get(current.parent_id) if current.parent_id else None

    product_part = f"{_url_part(product.name) or 'product'}-{product.id}"
    return "/products/" + "/".join(parts + [product_part])


def _item(g: str, product: Product, categories: list[Category],
          image_url: str, sku: str, price: int, stock: int,
          title: str, description: str, group_id: str | None = None) -> str:
    currency = product.currency if re.fullmatch(r"[A-Z]{3}", product.currency or "") else "EGP"
    availability = "in_stock" if stock > 0 else "out_of_stock"
    link = SITE_URL.rstrip("/") + _product_path(product, categories)
    fields = [
        ("g:id", sku),
        ("g:title", title),
        ("g:description", description or title),
        ("g:link", link),
        ("g:image_link", image_url),
        ("g:availability", availability),
        ("g:price", f"{price / 100:.2f} {currency}"),
        ("g:condition", "new"),
    ]
    if product.brand and product.brand.is_active:
        fields.append(("g:brand", product.brand.name))
    if group_id:
        fields.append(("g:item_group_id", group_id))

    return "<item>" + "".join(
        f"<{tag}>{_text(value)}</{tag}>" for tag, value in fields
    ) + "</item>"


@router.get("/feeds/google-merchant.xml")
def google_merchant_feed(db: Session = Depends(get_db)):
    products = db.scalars(
        select(Product)
        .where(Product.is_active.is_(True))
        .options(
            selectinload(Product.images),
            selectinload(Product.categories),
            selectinload(Product.brand),
            selectinload(Product.variants),
        )
        .order_by(Product.id)
    ).all()

    categories = db.scalars(select(Category)).all()
    items = []

    for product in products:
        images = sorted(
            product.images,
            key=lambda image: (not image.is_primary, image.sort_order, image.id),
        )
        if images:
            primary_image = images[0]
            image_url = primary_image.external_url or (
                settings.media_url_prefix.rstrip("/")
                + "/"
                + quote(primary_image.storage_key, safe="/")
            )
        else:
            image_url = product.image_url

        if image_url and image_url.startswith("/"):
            image_url = BACKEND_URL + image_url

        if not image_url or not re.match(r"^https?://", image_url, re.IGNORECASE):
            continue

        variants = [variant for variant in product.variants if variant.is_active]
        if variants:
            for variant in variants:
                items.append(_item(
                    "g", product, categories, image_url,
                    variant.sku,
                    variant.price_override or product.price,
                    variant.stock_quantity,
                    product.name + " - " + ", ".join(
                        f"{key}: {value}" for key, value in sorted(variant.attributes.items())
                    ),
                    product.description or product.name,
                    product.sku,
                ))
        else:
            items.append(_item(
                "g", product, categories, image_url,
                product.sku, product.price, product.stock_quantity,
                product.name, product.description or product.name,
            ))

    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">'
        '<channel>'
        f'<title>{_text(settings.app_name)}</title>'
        f'<link>{_text(SITE_URL)}</link>'
        f'<description>{_text(settings.app_name + " product feed")}</description>'
        + "".join(items)
        + '</channel></rss>'
    )
    return Response(
        content=xml,
        media_type="application/xml",
        headers={"Cache-Control": "public, max-age=3600"},
    )
