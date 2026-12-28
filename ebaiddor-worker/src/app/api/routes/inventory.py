from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser
from app.api.routes.categories import require_admin
from app.db.models import InventoryMovement, Product, ProductVariant, User
from app.db.session import get_db
from app.schemas import (
    InventoryMovementCreate,
    InventoryMovementResponse,
    ProductResponse,
    ProductVariantResponse,
)

router = APIRouter(prefix="/inventory", tags=["Inventory"])


@router.post(
    "/movements",
    response_model=InventoryMovementResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inventory_movement(
    data: InventoryMovementCreate,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):

    if data.quantity == 0:
        raise HTTPException(status_code=422, detail="Movement quantity cannot be zero")

    if data.movement_type in ("IN", "OUT") and data.quantity < 0:
        raise HTTPException(status_code=422, detail="IN and OUT quantities must be positive")

    reason = data.reason.strip()
    if not reason:
        raise HTTPException(status_code=422, detail="Movement reason cannot be empty")

    delta = data.quantity if data.movement_type in ("IN", "ADJUSTMENT") else -data.quantity

    if data.product_id is not None:
        target_model = Product
        target_id = data.product_id

        product = db.get(Product, target_id)
        if product is None:
            raise HTTPException(status_code=404, detail="Product not found")

        has_variants = db.scalar(
            select(ProductVariant.id)
            .where(ProductVariant.product_id == target_id)
            .limit(1)
        )
        if has_variants is not None:
            raise HTTPException(
                status_code=409,
                detail="This product uses variant stock. Use variant_id instead.",
            )
    else:
        target_model = ProductVariant
        target_id = data.variant_id

        if db.get(ProductVariant, target_id) is None:
            raise HTTPException(status_code=404, detail="Variant not found")

    statement = (
        update(target_model)
        .where(
            target_model.id == target_id,
            target_model.stock_quantity + delta >= 0,
        )
        .values(stock_quantity=target_model.stock_quantity + delta)
        .returning(target_model.stock_quantity)
        .execution_options(synchronize_session=False)
    )

    try:
        new_quantity = db.execute(statement).scalar_one_or_none()

        if new_quantity is None:
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="Insufficient stock for this movement",
            )

        movement = InventoryMovement(
            product_id=data.product_id,
            variant_id=data.variant_id,
            movement_type=data.movement_type,
            quantity=data.quantity,
            previous_quantity=new_quantity - delta,
            new_quantity=new_quantity,
            reason=reason,
            reference=data.reference,
            created_by=admin.id,
        )
        db.add(movement)
        db.commit()
        db.refresh(movement)
        return movement

    except HTTPException:
        raise
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Inventory movement could not be saved",
        )



@router.get(
    "/products/{product_id}/movements",
    response_model=list[InventoryMovementResponse],
)
def list_product_movements(
    product_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    if db.get(Product, product_id) is None:
        raise HTTPException(status_code=404, detail="Product not found")

    query = (
        select(InventoryMovement)
        .where(InventoryMovement.product_id == product_id)
        .order_by(
            InventoryMovement.created_at.desc(),
            InventoryMovement.id.desc(),
        )
        .offset(skip)
        .limit(limit)
    )
    return db.scalars(query).all()


@router.get("/low-stock", response_model=list[ProductResponse])
def list_low_stock_products(
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
    threshold: int = Query(default=5, ge=0),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    query = (
        select(Product)
        .where(
            Product.is_active.is_(True),
            Product.stock_quantity <= threshold,
            ~Product.variants.any(),
        )
        .order_by(Product.stock_quantity.asc(), Product.id.asc())
        .offset(skip)
        .limit(limit)
    )
    return db.scalars(query).all()


@router.get(
    "/variants/{variant_id}/movements",
    response_model=list[InventoryMovementResponse],
)
def list_variant_movements(
    variant_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    if db.get(ProductVariant, variant_id) is None:
        raise HTTPException(status_code=404, detail="Variant not found")

    query = (
        select(InventoryMovement)
        .where(InventoryMovement.variant_id == variant_id)
        .order_by(
            InventoryMovement.created_at.desc(),
            InventoryMovement.id.desc(),
        )
        .offset(skip)
        .limit(limit)
    )
    return db.scalars(query).all()


@router.get(
    "/low-stock-variants",
    response_model=list[ProductVariantResponse],
)
def list_low_stock_variants(
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
    threshold: int = Query(default=5, ge=0),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    query = (
        select(ProductVariant)
        .join(Product, Product.id == ProductVariant.product_id)
        .where(
            ProductVariant.is_active.is_(True),
            Product.is_active.is_(True),
            ProductVariant.stock_quantity <= threshold,
        )
        .order_by(
            ProductVariant.stock_quantity.asc(),
            ProductVariant.id.asc(),
        )
        .offset(skip)
        .limit(limit)
    )
    return db.scalars(query).all()
