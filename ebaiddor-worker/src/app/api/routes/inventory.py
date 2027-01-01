from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.routes.auth import AuthenticatedUser
from app.api.routes.categories import require_admin
from app.db.models import InventoryMovement, Product, ProductVariant, User
from app.db.session import get_db
from app.schemas import (
    InventoryMovementCreate,
    InventoryMovementResponse,
    ProductResponse,
    ProductVariantResponse,
    DirectionalStockAllocation,
    DirectionalStockAdjustment,
)

router = APIRouter(prefix="/inventory", tags=["Inventory"])


@router.post("/products/{product_id}/allocate-directions")
def allocate_directional_stock(
    product_id: int,
    data: DirectionalStockAllocation,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    total = data.right_quantity + data.left_quantity
    allocation_reference = f"direction-allocation:{product_id}:{data.request_id}"

    try:
        product = db.scalar(
            select(Product)
            .where(Product.id == product_id)
            .with_for_update()
        )
        if product is None:
            raise HTTPException(status_code=404, detail="Product not found")

        if product.category_id != 1:
            raise HTTPException(
                status_code=409,
                detail="Directional allocation is only available for armored doors",
            )

        variants = db.scalars(
            select(ProductVariant)
            .where(
                ProductVariant.product_id == product_id,
                ProductVariant.is_active.is_(True),
            )
            .with_for_update()
        ).all()

        directions = {}
        for variant in variants:
            direction = variant.attributes.get("الاتجاه")
            expected_sku = (
                f"{product.sku}-R" if direction == "يمين"
                else f"{product.sku}-L" if direction == "شمال"
                else None
            )

            if (
                direction not in ("يمين", "شمال")
                or variant.attributes != {"الاتجاه": direction}
                or variant.sku != expected_sku
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Unexpected or non-canonical active variant on armored door",
                )

            if direction in directions:
                raise HTTPException(
                    status_code=409,
                    detail="Duplicate directional variants found",
                )
            directions[direction] = variant

        if set(directions) != {"يمين", "شمال"}:
            raise HTTPException(
                status_code=409,
                detail="Both active right and left variants are required",
            )

        previous_movements = db.scalars(
            select(InventoryMovement).where(
                InventoryMovement.reference == allocation_reference,
            )
        ).all()

        previous_out = [
            movement
            for movement in previous_movements
            if movement.product_id == product_id
            and movement.variant_id is None
            and movement.movement_type == "OUT"
        ]

        if previous_movements:
            expected_in = {
                directions["يمين"].id: data.right_quantity,
                directions["شمال"].id: data.left_quantity,
            }
            expected_in = {
                variant_id: quantity
                for variant_id, quantity in expected_in.items()
                if quantity > 0
            }

            actual_in = {}
            valid_movements = len(previous_out) == 1

            for movement in previous_movements:
                if (
                    movement.movement_type == "IN"
                    and movement.product_id is None
                    and movement.variant_id in expected_in
                ):
                    actual_in[movement.variant_id] = (
                        actual_in.get(movement.variant_id, 0)
                        + movement.quantity
                    )
                elif not (
                    movement.movement_type == "OUT"
                    and movement.product_id == product_id
                    and movement.variant_id is None
                ):
                    valid_movements = False

            if (
                not valid_movements
                or len(previous_movements) != 1 + len(expected_in)
                or actual_in != expected_in
                or previous_out[0].quantity != total
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Previous allocation record is incomplete or does not match this request",
                )

            return {
                "product_id": product_id,
                "allocated_quantity": total,
                "stock_quantity": product.stock_quantity,
                "right_stock_quantity": directions["يمين"].stock_quantity,
                "left_stock_quantity": directions["شمال"].stock_quantity,
            }

        result = db.execute(
            update(Product)
            .where(
                Product.id == product_id,
                Product.stock_quantity >= total,
            )
            .values(stock_quantity=Product.stock_quantity - total)
            .returning(Product.stock_quantity)
            .execution_options(synchronize_session=False)
        )
        new_base_stock = result.scalar_one_or_none()

        if new_base_stock is None:
            raise HTTPException(
                status_code=409,
                detail="Allocation exceeds available general stock",
            )

        new_variant_stocks = {}

        for direction, quantity in (
            ("يمين", data.right_quantity),
            ("شمال", data.left_quantity),
        ):
            variant = directions[direction]

            if quantity == 0:
                new_variant_stocks[direction] = variant.stock_quantity
                continue

            update_result = db.execute(
                update(ProductVariant)
                .where(
                    ProductVariant.id == variant.id,
                    ProductVariant.is_active.is_(True),
                )
                .values(
                    stock_quantity=ProductVariant.stock_quantity + quantity
                )
                .returning(ProductVariant.stock_quantity)
                .execution_options(synchronize_session=False)
            )
            new_stock = update_result.scalar_one_or_none()

            if new_stock is None:
                raise HTTPException(
                    status_code=409,
                    detail=f"Could not allocate stock to {direction}",
                )

            new_variant_stocks[direction] = new_stock

            db.add(
                InventoryMovement(
                    product_id=None,
                    variant_id=variant.id,
                    movement_type="IN",
                    quantity=quantity,
                    previous_quantity=new_stock - quantity,
                    new_quantity=new_stock,
                    reason=data.reason,
                    reference=allocation_reference,
                    created_by=admin.id,
                )
            )

        db.add(
            InventoryMovement(
                product_id=product_id,
                variant_id=None,
                movement_type="OUT",
                quantity=total,
                previous_quantity=new_base_stock + total,
                new_quantity=new_base_stock,
                reason=data.reason,
                reference=allocation_reference,
                created_by=admin.id,
            )
        )

        db.commit()

        return {
            "product_id": product_id,
            "allocated_quantity": total,
            "stock_quantity": new_base_stock,
            "right_stock_quantity": new_variant_stocks["يمين"],
            "left_stock_quantity": new_variant_stocks["شمال"],
        }

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise



@router.post("/products/{product_id}/set-direction-stocks")
def adjust_directional_stock(
    product_id: int,
    data: DirectionalStockAdjustment,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    deltas = {"يمين": data.right_delta, "شمال": data.left_delta}

    try:
        product = db.scalar(
            select(Product).where(Product.id == product_id).with_for_update()
        )
        if product is None:
            raise HTTPException(status_code=404, detail="Product not found")
        if product.category_id != 1:
            raise HTTPException(status_code=409, detail="Armored doors only")

        variants = db.scalars(
            select(ProductVariant)
            .where(
                ProductVariant.product_id == product_id,
                ProductVariant.is_active.is_(True),
            )
            .with_for_update()
        ).all()

        directions = {}
        for variant in variants:
            direction = variant.attributes.get("الاتجاه")
            expected_sku = (
                f"{product.sku}-R" if direction == "يمين"
                else f"{product.sku}-L" if direction == "شمال"
                else None
            )
            if (
                direction not in ("يمين", "شمال")
                or variant.attributes != {"الاتجاه": direction}
                or variant.sku != expected_sku
                or direction in directions
            ):
                raise HTTPException(status_code=409, detail="Invalid directional variants")
            directions[direction] = variant

        if set(directions) != {"يمين", "شمال"}:
            raise HTTPException(status_code=409, detail="Both directions are required")

        references = {
            direction: f"direction-stock:{product_id}:{data.request_id}:{variant.id}"
            for direction, variant in directions.items()
        }
        existing = {}
        for direction, reference in references.items():
            rows = db.scalars(
                select(InventoryMovement).where(InventoryMovement.reference == reference)
            ).all()
            if rows:
                existing[direction] = rows

        expected = {direction for direction, delta in deltas.items() if delta != 0}
        if existing:
            if set(existing) != expected or any(len(rows) != 1 for rows in existing.values()):
                raise HTTPException(status_code=409, detail="Previous adjustment is incomplete")

            for direction, rows in existing.items():
                movement = rows[0]
                if (
                    movement.product_id is not None
                    or movement.variant_id != directions[direction].id
                    or movement.movement_type != "ADJUSTMENT"
                    or movement.quantity != deltas[direction]
                    or movement.reason != data.reason.strip()
                ):
                    raise HTTPException(status_code=409, detail="Request ID already used")

            return {
                "product_id": product_id,
                "right_stock_quantity": directions["يمين"].stock_quantity,
                "left_stock_quantity": directions["شمال"].stock_quantity,
                "already_applied": True,
            }

        new_stocks = {}
        for direction, delta in deltas.items():
            variant = directions[direction]
            if delta == 0:
                new_stocks[direction] = variant.stock_quantity
                continue

            result = db.execute(
                update(ProductVariant)
                .where(
                    ProductVariant.id == variant.id,
                    ProductVariant.is_active.is_(True),
                    ProductVariant.stock_quantity + delta >= 0,
                )
                .values(stock_quantity=ProductVariant.stock_quantity + delta)
                .returning(ProductVariant.stock_quantity)
                .execution_options(synchronize_session=False)
            )
            new_quantity = result.scalar_one_or_none()
            if new_quantity is None:
                raise HTTPException(
                    status_code=409,
                    detail=f"Insufficient current stock for {direction}",
                )

            new_stocks[direction] = new_quantity
            db.add(
                InventoryMovement(
                    product_id=None,
                    variant_id=variant.id,
                    movement_type="ADJUSTMENT",
                    quantity=delta,
                    previous_quantity=new_quantity - delta,
                    new_quantity=new_quantity,
                    reason=data.reason.strip(),
                    reference=references[direction],
                    created_by=admin.id,
                )
            )

        db.commit()
        return {
            "product_id": product_id,
            "right_stock_quantity": new_stocks["يمين"],
            "left_stock_quantity": new_stocks["شمال"],
            "already_applied": False,
        }

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.get("/overview")
def inventory_overview(
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
    search: str | None = Query(default=None, max_length=120),
    include_inactive: bool = Query(default=False),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    query = (
        select(Product)
        .options(selectinload(Product.variants))
    )
    if not include_inactive:
        query = query.where(Product.is_active.is_(True))

    term = search.strip() if search else ""
    if term:
        pattern = f"%{term}%"
        query = query.where(
            or_(
                Product.name.ilike(pattern),
                Product.name_en.ilike(pattern),
                Product.sku.ilike(pattern),
                Product.variants.any(ProductVariant.sku.ilike(pattern)),
            )
        )

    products = db.scalars(
        query.order_by(Product.name.asc(), Product.id.asc())
        .offset(skip)
        .limit(limit)
    ).all()

    return [
        {
            "id": product.id,
            "name": product.name,
            "sku": product.sku,
            "stock_quantity": product.stock_quantity,
            "is_active": product.is_active,
            "has_variants": bool(product.variants),
            "variants": [
                {
                    "id": variant.id,
                    "product_id": variant.product_id,
                    "sku": variant.sku,
                    "attributes": variant.attributes,
                    "stock_quantity": variant.stock_quantity,
                }
                for variant in product.variants
                if variant.is_active
            ],
        }
        for product in products
    ]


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
        .options(selectinload(Product.variants))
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
