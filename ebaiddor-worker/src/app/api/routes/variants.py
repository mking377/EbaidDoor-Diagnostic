import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser
from app.api.routes.categories import require_admin
from app.db.models import InventoryMovement, Product, ProductVariant, User
from app.db.session import get_db
from app.schemas import ProductVariantCreate, ProductVariantResponse, ProductVariantUpdate

router = APIRouter(
    prefix="/products/{product_id}/variants",
    tags=["Product Variants"],
)


def get_product_or_404(db: Session, product_id: int) -> Product:
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


def get_variant_or_404(
    db: Session,
    product_id: int,
    variant_id: int,
) -> ProductVariant:
    variant = db.scalar(
        select(ProductVariant).where(
            ProductVariant.id == variant_id,
            ProductVariant.product_id == product_id,
        )
    )
    if variant is None:
        raise HTTPException(status_code=404, detail="Variant not found")
    return variant


def make_attributes_key(attributes: dict[str, str]) -> str:
    return json.dumps(
        attributes,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )


def get_canonical_direction(
    product: Product,
    variant: ProductVariant,
) -> str | None:
    direction = variant.attributes.get("الاتجاه")
    if direction not in ("يمين", "شمال"):
        return None

    expected_sku = f"{product.sku}-{'R' if direction == 'يمين' else 'L'}"
    if (
        variant.attributes != {"الاتجاه": direction}
        or variant.sku != expected_sku
    ):
        return None

    return direction


@router.get("", response_model=list[ProductVariantResponse])
def list_variants(product_id: int, db: Session = Depends(get_db)):
    get_product_or_404(db, product_id)
    query = (
        select(ProductVariant)
        .where(
            ProductVariant.product_id == product_id,
            ProductVariant.is_active.is_(True),
        )
        .order_by(ProductVariant.id)
    )
    return db.scalars(query).all()


@router.get(
    "/admin",
    response_model=list[ProductVariantResponse],
)
def list_admin_variants(
    product_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    get_product_or_404(db, product_id)
    query = (
        select(ProductVariant)
        .where(ProductVariant.product_id == product_id)
        .order_by(ProductVariant.id)
    )
    return db.scalars(query).all()


@router.post(
    "",
    response_model=ProductVariantResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_variant(
    product_id: int,
    data: ProductVariantCreate,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)

    if product.category_id == 1:
        direction = data.attributes.get("الاتجاه")
        expected = {
            "يمين": f"{product.sku}-R",
            "شمال": f"{product.sku}-L",
        }
        if (
            direction not in expected
            or data.attributes != {"الاتجاه": direction}
            or data.sku.strip() != expected[direction]
            or not data.is_active
        ):
            raise HTTPException(
                status_code=409,
                detail="Armored doors only support active canonical right and left variants.",
            )
    else:
        if product.stock_quantity > 0:
            raise HTTPException(
                status_code=409,
                detail="Product has direct stock. Clear it through inventory before adding variants.",
            )

        product_history = db.scalar(
            select(InventoryMovement.id)
            .where(InventoryMovement.product_id == product_id)
            .limit(1)
        )
        if product_history is not None:
            raise HTTPException(
                status_code=409,
                detail="Product has inventory history and cannot switch to variant stock.",
            )

    duplicate_product_sku = db.scalar(
        select(Product.id).where(Product.sku == data.sku)
    )
    duplicate_variant_sku = db.scalar(
        select(ProductVariant.id).where(ProductVariant.sku == data.sku)
    )
    if duplicate_product_sku is not None or duplicate_variant_sku is not None:
        raise HTTPException(status_code=409, detail="SKU already exists")

    attributes_key = make_attributes_key(data.attributes)
    duplicate_attributes = db.scalar(
        select(ProductVariant.id).where(
            ProductVariant.product_id == product_id,
            ProductVariant.attributes_key == attributes_key,
        )
    )
    if duplicate_attributes is not None:
        raise HTTPException(
            status_code=409,
            detail="This variant combination already exists",
        )

    initial_stock = data.stock_quantity
    variant = ProductVariant(
        product_id=product_id,
        sku=data.sku.strip(),
        attributes=data.attributes,
        attributes_key=attributes_key,
        price_override=data.price_override,
        stock_quantity=0,
        is_active=data.is_active,
    )
    db.add(variant)

    try:
        db.flush()

        if initial_stock > 0:
            variant.stock_quantity = initial_stock
            db.add(
                InventoryMovement(
                    product_id=None,
                    variant_id=variant.id,
                    movement_type="IN",
                    quantity=initial_stock,
                    previous_quantity=0,
                    new_quantity=initial_stock,
                    reason="Initial variant stock",
                    reference=None,
                    created_by=admin.id,
                )
            )

        db.commit()
        db.refresh(variant)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Duplicate SKU or variant combination",
        )

    return variant


@router.patch("/{variant_id}", response_model=ProductVariantResponse)
def update_variant(
    product_id: int,
    variant_id: int,
    data: ProductVariantUpdate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    variant = get_variant_or_404(db, product_id, variant_id)

    changes = data.model_dump(exclude_unset=True)

    if product.category_id == 1:
        direction = get_canonical_direction(product, variant)

        if direction is not None:
            expected_sku = f"{product.sku}-{'R' if direction == 'يمين' else 'L'}"
            expected_attributes = {"الاتجاه": direction}

            if "sku" in changes and changes["sku"] != expected_sku:
                raise HTTPException(
                    status_code=409,
                    detail="Armored door variant SKU cannot be changed",
                )

            if (
                "attributes" in changes
                and changes["attributes"] != expected_attributes
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Armored door direction cannot be changed",
                )

            if changes.get("is_active") is False:
                raise HTTPException(
                    status_code=409,
                    detail="Armored door direction variants cannot be deactivated",
                )
        else:
            if "sku" in changes and changes["sku"] != variant.sku:
                raise HTTPException(
                    status_code=409,
                    detail="Legacy variant SKU cannot be changed.",
                )

            if (
                "attributes" in changes
                and changes["attributes"] != variant.attributes
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Legacy variant attributes cannot be changed.",
                )

    if "sku" in changes and changes["sku"] is not None:
        changes["sku"] = changes["sku"].strip()

        product_sku = db.scalar(
            select(Product.id).where(Product.sku == changes["sku"])
        )
        variant_sku = db.scalar(
            select(ProductVariant.id).where(
                ProductVariant.sku == changes["sku"],
                ProductVariant.id != variant_id,
            )
        )
        if product_sku is not None or variant_sku is not None:
            raise HTTPException(status_code=409, detail="SKU already exists")

    if "attributes" in changes and changes["attributes"] is not None:
        attributes_key = make_attributes_key(changes["attributes"])
        duplicate = db.scalar(
            select(ProductVariant.id).where(
                ProductVariant.product_id == product_id,
                ProductVariant.attributes_key == attributes_key,
                ProductVariant.id != variant_id,
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=409,
                detail="This variant combination already exists",
            )
        changes["attributes_key"] = attributes_key

    for field, value in changes.items():
        setattr(variant, field, value)

    try:
        db.commit()
        db.refresh(variant)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Duplicate SKU or variant combination",
        )

    return variant


@router.delete("/{variant_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_variant(
    product_id: int,
    variant_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    product = get_product_or_404(db, product_id)
    variant = get_variant_or_404(db, product_id, variant_id)

    if (
        product.category_id == 1
        and get_canonical_direction(product, variant) is not None
    ):
        raise HTTPException(
            status_code=409,
            detail="Canonical armored door direction variants cannot be deleted",
        )

    has_history = db.scalar(
        select(InventoryMovement.id)
        .where(InventoryMovement.variant_id == variant_id)
        .limit(1)
    )

    if has_history is not None or variant.stock_quantity > 0:
        variant.is_active = False
    else:
        db.delete(variant)

    db.commit()
    return None
