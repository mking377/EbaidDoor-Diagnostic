from pathlib import Path
from uuid import uuid4
import logging

import re
import unicodedata

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.routes.auth import AuthenticatedUser
from app.api.routes.categories import require_admin
from app.db.models import (Brand, Category, Product, ProductImage, ProductVariant, InventoryMovement, User)
from app.db.session import get_db
from app.core.config import settings
from app.schemas import (
    ProductCreate,
    ProductImageResponse,
    ProductImageUpdate,
    ProductResponse,
    ProductUpdate,
)
from app.services.storage import LocalImageStorage
from app.services.imagekit import ImageKitError, ImageKitStorage


router = APIRouter(prefix="/products", tags=["Products"])
storage = LocalImageStorage(persist=settings.environment != "cloudflare")

_ARABIC_LATIN = {
    "ا": "a", "أ": "a", "إ": "i", "آ": "a",
    "ب": "b", "ت": "t", "ث": "th", "ج": "j",
    "ح": "h", "خ": "kh", "د": "d", "ذ": "dh",
    "ر": "r", "ز": "z", "س": "s", "ش": "sh",
    "ص": "s", "ض": "d", "ط": "t", "ظ": "z",
    "ع": "a", "غ": "gh", "ف": "f", "ق": "q",
    "ك": "k", "ل": "l", "م": "m", "ن": "n",
    "ه": "h", "ة": "h", "و": "w", "ي": "y",
    "ى": "a", "ؤ": "w", "ئ": "y", "ء": "",
}

def generate_product_slug(db: Session, source: str, exclude_id: int | None = None) -> str:
    normalized = unicodedata.normalize("NFKD", source.strip().lower())
    pieces = []

    for char in normalized:
        if char in _ARABIC_LATIN:
            pieces.append(_ARABIC_LATIN[char])
        elif unicodedata.category(char) == "Mn":
            continue
        elif char.isascii() and char.isalnum():
            pieces.append(char)
        elif char.isspace() or char in "-_":
            pieces.append("-")

    base = re.sub(r"-+", "-", "".join(pieces)).strip("-") or "product"
    base = base[:190].rstrip("-")
    candidate = base
    number = 2

    while True:
        query = select(Product.id).where(Product.slug == candidate)
        if exclude_id is not None:
            query = query.where(Product.id != exclude_id)
        if db.scalar(query) is None:
            return candidate
        suffix = f"-{number}"
        candidate = f"{base[:200-len(suffix)].rstrip('-')}{suffix}"
        number += 1


def validate_category(db: Session, category_id: int) -> None:
    category = db.get(Category, category_id)

    if category is None or not category.is_active:
        raise HTTPException(
            status_code=404,
            detail="Active category not found",
        )



def validate_brand(db: Session, brand_id: int | None) -> None:
    if brand_id is None:
        return
    brand = db.get(Brand, brand_id)
    if brand is None or not brand.is_active:
        raise HTTPException(status_code=404, detail="Active brand not found")

def validate_prices(price, compare_at_price) -> None:
    if compare_at_price is not None and compare_at_price <= price:
        raise HTTPException(
            status_code=422,
            detail="Compare-at price must be greater than the selling price",
        )


def get_product_or_404(db: Session, product_id: int) -> Product:
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


def get_product_image_or_404(
    db: Session,
    product_id: int,
    image_id: int,
) -> ProductImage:
    image = db.scalar(
        select(ProductImage).where(
            ProductImage.id == image_id,
            ProductImage.product_id == product_id,
        )
    )
    if image is None:
        raise HTTPException(status_code=404, detail="Product image not found")
    return image


def image_url(storage_key: str) -> str:
    return storage.public_url(storage_key)


def product_image_url(image: ProductImage) -> str:
    return image.external_url or image_url(image.storage_key)


logger = logging.getLogger(__name__)


async def delete_external_image(file_id: str | None) -> None:
    if not file_id or not settings.imagekit_private_key:
        return
    try:
        await ImageKitStorage().delete_file(file_id)
    except ImageKitError:
        # The database record is already gone; remote cleanup can be retried.
        logger.warning(
            "ImageKit cleanup failed for file_id=%s",
            file_id,
            exc_info=True,
        )


@router.get("/sitemap-data")
def sitemap_data(db: Session = Depends(get_db)):
    products = db.execute(
        select(
            Product.id,
            Product.name,
            Product.category_id,
            Product.updated_at,
        ).where(Product.is_active.is_(True))
        .order_by(Product.id)
    ).all()

    categories = db.execute(
        select(
            Category.id,
            Category.name,
            Category.parent_id,
        ).where(Category.is_active.is_(True))
        .order_by(Category.id)
    ).all()

    return {
        "products": [
            {
                "id": row.id,
                "name": row.name,
                "category_id": row.category_id,
                "updated_at": row.updated_at,
            }
            for row in products
        ],
        "categories": [
            {
                "id": row.id,
                "name": row.name,
                "parent_id": row.parent_id,
            }
            for row in categories
        ],
    }


@router.get("", response_model=list[ProductResponse])
def list_products(
    db: Session = Depends(get_db),
    category_id: int | None = Query(default=None, gt=0),
    search: str | None = Query(default=None, max_length=120),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
):
    query = (
        select(Product)
        .options(
            selectinload(Product.images),
            selectinload(Product.categories),
            selectinload(Product.variants),
        )
        .where(Product.is_active.is_(True))
    )

    if category_id is not None:
        query = query.where(Product.categories.any(Category.id == category_id))

    search_term = search.strip() if search else ""
    if search_term:
        pattern = f"%{search_term}%"
        query = query.where(
            or_(
                Product.name.ilike(pattern),
                Product.name_en.ilike(pattern),
                Product.description.ilike(pattern),
                Product.description_en.ilike(pattern),
            )
        )

    query = query.order_by(Product.created_at.desc())
    query = query.offset(skip).limit(limit)

    return db.scalars(query).all()


@router.get("/admin/all", response_model=list[ProductResponse])
def admin_list_products(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=100),
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    query = (
        select(Product)
        .options(
            selectinload(Product.images),
            selectinload(Product.categories),
            selectinload(Product.variants),
        )
        .order_by(Product.created_at.desc())
        .offset(skip)
        .limit(limit)
    )
    return db.scalars(query).all()


@router.get("/{product_id}", response_model=ProductResponse)
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
):
    product = db.scalar(
        select(Product)
        .options(
            selectinload(Product.images),
            selectinload(Product.categories),
            selectinload(Product.variants),
        )
        .where(Product.id == product_id)
    )

    if product is None or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found")

    return product


@router.post(
    "",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_product(
    data: ProductCreate,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    category_ids = data.category_ids or [data.category_id]
    for category_id in category_ids:
        validate_category(db, category_id)

    validate_brand(db, data.brand_id)
    validate_prices(data.price, data.compare_at_price)

    if data.slug and db.scalar(select(Product.id).where(Product.slug == data.slug)):
        raise HTTPException(status_code=409, detail="Product slug already exists")

    initial_stock = data.stock_quantity
    product_data = data.model_dump(
        exclude={"stock_quantity", "category_ids", "category_id"}
    )
    product_data["sku"] = f"TEMP-{uuid4().hex}"
    product_data["slug"] = data.slug or generate_product_slug(
        db, data.name_en or data.name
    )
    product = Product(
        **product_data,
        category_id=category_ids[0],
        stock_quantity=0,
    )
    categories_by_id = {
        category.id: category
        for category in db.scalars(
            select(Category).where(Category.id.in_(category_ids))
        ).all()
    }
    product.categories = [categories_by_id[item] for item in category_ids]
    db.add(product)

    try:
        db.flush()

        base_sku = f"EBD-P{product.id}"
        final_sku = base_sku
        suffix = 1

        while (
            db.scalar(
                select(Product.id).where(
                    Product.sku == final_sku,
                    Product.id != product.id,
                )
            )
            is not None
            or db.scalar(
                select(ProductVariant.id).where(
                    ProductVariant.sku == final_sku
                )
            )
            is not None
        ):
            final_sku = f"{base_sku}-{suffix}"
            suffix += 1

        product.sku = final_sku
        db.flush()

        if initial_stock > 0:
            db.add(
                InventoryMovement(
                    product_id=product.id,
                    movement_type="IN",
                    quantity=initial_stock,
                    previous_quantity=0,
                    new_quantity=initial_stock,
                    reason="Initial stock",
                    reference=None,
                    created_by=admin.id,
                )
            )
            product.stock_quantity = initial_stock

        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Product or initial inventory conflicts with existing data",
        )

    db.refresh(product)
    return product


@router.patch("/{product_id}", response_model=ProductResponse)
def update_product(
    product_id: int,
    data: ProductUpdate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    changes = data.model_dump(exclude_unset=True)

    if "slug" in changes and changes["slug"] is None:
        changes["slug"] = generate_product_slug(
            db,
            changes.get("name_en") or product.name_en or changes.get("name") or product.name,
            exclude_id=product_id,
        )

    target_category_id = None
    if "category_ids" in changes:
        requested_category_ids = changes["category_ids"]
        if requested_category_ids:
            target_category_id = requested_category_ids[0]
    elif "category_id" in changes:
        target_category_id = changes["category_id"]

    if (
        target_category_id is not None
        and (product.category_id == 1) != (target_category_id == 1)
    ):
        has_variants = db.scalar(
            select(ProductVariant.id)
            .where(ProductVariant.product_id == product_id)
            .limit(1)
        )
        has_inventory_history = db.scalar(
            select(InventoryMovement.id)
            .where(
                (InventoryMovement.product_id == product_id)
                | (
                    InventoryMovement.variant_id.in_(
                        select(ProductVariant.id).where(
                            ProductVariant.product_id == product_id
                        )
                    )
                )
            )
            .limit(1)
        )

        if (
            product.stock_quantity > 0
            or has_variants is not None
            or has_inventory_history is not None
        ):
            raise HTTPException(
                status_code=409,
                detail=(
                    "Cannot change between armored and internal door stock "
                    "models while stock, variants, or inventory history exist."
                ),
            )

    if "category_ids" in changes:
        category_ids = changes.pop("category_ids")
        if category_ids is None:
            raise HTTPException(status_code=422, detail="category_ids cannot be null")
        for category_id in category_ids:
            validate_category(db, category_id)
        categories_by_id = {
            category.id: category
            for category in db.scalars(
                select(Category).where(Category.id.in_(category_ids))
            ).all()
        }
        product.categories = [categories_by_id[item] for item in category_ids]
        product.category_id = category_ids[0]
    elif "category_id" in changes:
        if changes["category_id"] is None:
            raise HTTPException(status_code=422, detail="Category cannot be null")
        validate_category(db, changes["category_id"])
        product.category_id = changes["category_id"]
        product.categories = [db.get(Category, changes["category_id"])]
        changes.pop("category_id")

    if (
        product.category_id == 1
        and "sku" in changes
        and changes["sku"] != product.sku
    ):
        has_variants = db.scalar(
            select(ProductVariant.id)
            .where(ProductVariant.product_id == product_id)
            .limit(1)
        )
        if has_variants is not None:
            raise HTTPException(
                status_code=409,
                detail="Armored door SKU cannot be changed while direction variants exist.",
            )

    if "brand_id" in changes:
        validate_brand(db, changes["brand_id"])

    if "price" in changes and changes["price"] is None:
        raise HTTPException(status_code=422, detail="Price cannot be null")

    new_price = changes.get("price", product.price)
    new_compare_price = changes.get(
        "compare_at_price", product.compare_at_price
    )
    validate_prices(new_price, new_compare_price)

    if "slug" in changes and changes["slug"] != product.slug:
        existing = db.scalar(
            select(Product.id).where(
                Product.slug == changes["slug"],
                Product.id != product_id,
            )
        )
        if existing:
            raise HTTPException(
                status_code=409,
                detail="Product slug already exists",
            )

    for field, value in changes.items():
        setattr(product, field, value)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Product data conflicts with an existing record",
        )

    db.refresh(product)
    return product


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    image_records = [
        (image.storage_key, image.external_file_id)
        for image in product.images
    ]

    db.delete(product)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Product has inventory history and cannot be deleted. Deactivate it instead.",
        )

    for key, file_id in image_records:
        if file_id:
            await delete_external_image(file_id)
        else:
            try:
                storage.delete(key)
            except OSError:
                pass

    return None




@router.post(
    "/{product_id}/images",
    response_model=ProductImageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_product_image(
    product_id: int,
    file: UploadFile = File(...),
    alt_text: str | None = Form(default=None, max_length=300),
    sort_order: int = Form(default=0, ge=0),
    is_primary: bool = Form(default=False),
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)

    # Temporary free-plan policy: reject images above 1 MiB.
    # The original compression implementation remains preserved in storage.py.
    max_bytes = 1024 * 1024
    try:
        content = await file.read(max_bytes + 1)
    finally:
        await file.close()

    if len(content) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds the upload size limit",
        )

    filename = (file.filename or "image").replace("\\", "/")
    original_filename = Path(filename).name[:255] or "image"

    try:
        saved = storage.save_product_image(product_id, content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except OSError:
        raise HTTPException(
            status_code=500,
            detail="Could not process uploaded image",
        ) from None

    use_imagekit = bool(settings.imagekit_private_key)
    if settings.environment == "cloudflare" and not use_imagekit:
        try:
            storage.delete(saved.storage_key)
        except OSError:
            pass
        raise HTTPException(
            status_code=503,
            detail="Image storage is not configured",
        )

    external_url = None
    external_file_id = None

    if use_imagekit:
        try:
            external_url, external_file_id = (
                await ImageKitStorage().upload_product_image(
                    product_id,
                    Path(saved.storage_key).name,
                    saved.data,
                    saved.content_type,
                )
            )
        except ImageKitError:
            try:
                storage.delete(saved.storage_key)
            except OSError:
                pass
            raise HTTPException(
                status_code=502,
                detail="Could not upload image to image provider",
            ) from None

        try:
            storage.delete(saved.storage_key)
        except OSError:
            pass

    existing_images = list(
        db.scalars(
            select(ProductImage)
            .where(ProductImage.product_id == product_id)
            .order_by(ProductImage.sort_order, ProductImage.id)
        ).all()
    )

    make_primary = is_primary or not existing_images
    if make_primary:
        for existing in existing_images:
            existing.is_primary = False

    image = ProductImage(
        product_id=product_id,
        storage_key=saved.storage_key,
        image_data=None,
        external_url=external_url,
        external_file_id=external_file_id,
        original_filename=original_filename,
        content_type=saved.content_type,
        size_bytes=saved.size_bytes,
        width=saved.width,
        height=saved.height,
        alt_text=alt_text,
        is_primary=make_primary,
        sort_order=sort_order,
    )
    db.add(image)

    if make_primary:
        product.image_url = external_url or image_url(saved.storage_key)

    try:
        db.commit()
    except Exception:
        db.rollback()
        if external_file_id:
            await delete_external_image(external_file_id)
        else:
            try:
                storage.delete(saved.storage_key)
            except OSError:
                pass
        raise

    # Refresh is deliberately outside the commit cleanup block.
    # A refresh failure after a successful commit must not delete
    # an image that is already referenced by a persisted DB row.
    db.refresh(image)

    return image




@router.patch(
    "/{product_id}/images/{image_id}",
    response_model=ProductImageResponse,
)
def update_product_image(
    product_id: int,
    image_id: int,
    data: ProductImageUpdate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    image = get_product_image_or_404(db, product_id, image_id)
    changes = data.model_dump(exclude_unset=True)

    if "sort_order" in changes:
        image.sort_order = changes["sort_order"]

    if changes.get("is_primary") is True:
        for other in product.images:
            other.is_primary = other.id == image.id
        product.image_url = product_image_url(image)

    elif changes.get("is_primary") is False and image.is_primary:
        alternatives = [
            other for other in product.images if other.id != image.id
        ]
        if not alternatives:
            raise HTTPException(
                status_code=422,
                detail="The only product image must remain the primary image",
            )

        image.is_primary = False
        new_primary = sorted(
            alternatives,
            key=lambda item: (item.sort_order, item.id),
        )[0]
        new_primary.is_primary = True
        product.image_url = product_image_url(new_primary)

    if "alt_text" in changes:
        image.alt_text = changes["alt_text"]

    db.commit()
    db.refresh(image)
    return image


@router.delete(
    "/{product_id}/images/{image_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_product_image(
    product_id: int,
    image_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    image = get_product_image_or_404(db, product_id, image_id)

    deleted_key = image.storage_key
    deleted_file_id = image.external_file_id
    was_primary = image.is_primary

    db.delete(image)

    if was_primary:
        remaining = [
            other for other in product.images if other.id != image_id
        ]
        new_primary = (
            sorted(remaining, key=lambda item: (item.sort_order, item.id))[0]
            if remaining
            else None
        )

        for other in remaining:
            other.is_primary = other.id == (
                new_primary.id if new_primary else None
            )

        product.image_url = (
            product_image_url(new_primary) if new_primary else None
        )

    db.commit()

    if deleted_file_id:
        await delete_external_image(deleted_file_id)
    else:
        try:
            storage.delete(deleted_key)
        except OSError:
            pass

    return None
