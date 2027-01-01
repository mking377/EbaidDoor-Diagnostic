import hashlib
import json
import secrets
from collections import defaultdict

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser, get_current_user
from app.api.routes.categories import require_admin
from app.db.models import (
    CartItem,
    InventoryMovement,
    Order,
    OrderItem,
    Product,
    ProductVariant,
)
from app.db.session import get_db
from app.schemas import (
    CheckoutRequest,
    OrderResponse,
    OrderStatusUpdate,
)

router = APIRouter(prefix="/orders", tags=["Orders"])


def order_fingerprint(phone: str, items: list[CartItem]) -> str:
    payload = {
        "phone": phone,
        "items": sorted(
            [
                {
                    "product_id": item.product_id,
                    "variant_id": item.variant_id,
                    "quantity": item.quantity,
                }
                for item in items
            ],
            key=lambda x: (x["product_id"] or 0, x["variant_id"] or 0),
        ),
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def order_number() -> str:
    return (
        "ED-"
        + datetime.now(UTC).strftime("%Y%m%d%H%M%S")
        + "-"
        + secrets.token_hex(4).upper()
    )


def load_order(db: Session, order_id: int) -> Order:
    order = db.scalar(
        select(Order).where(Order.id == order_id)
    )
    if order is None:
        raise HTTPException(404, "Order not found")
    return order


def orders_response(db: Session, orders: list[Order]):
    if not orders:
        return []

    order_ids = [order.id for order in orders]
    rows = db.scalars(
        select(OrderItem)
        .where(OrderItem.order_id.in_(order_ids))
        .order_by(OrderItem.order_id, OrderItem.id)
    ).all()

    items_by_order = defaultdict(list)
    for item in rows:
        items_by_order[item.order_id].append(item)

    result = []
    for order in orders:
        result.append({
            "id": order.id,
            "order_number": order.order_number,
            "status": order.status,
            "payment_method": order.payment_method,
            "customer_phone": order.customer_phone,
            "items": [
                {
                    "id": item.id,
                    "product_id": item.product_id,
                    "variant_id": item.variant_id,
                    "product_name": item.product_name,
                    "sku": item.sku,
                    "variant_attributes": item.variant_attributes,
                    "unit_price": item.unit_price,
                    "quantity": item.quantity,
                    "line_total": item.line_total,
                }
                for item in items_by_order[order.id]
            ],
            "total_amount": order.total_amount,
            "currency": order.currency,
            "cancellation_reason": order.cancellation_reason,
            "created_at": order.created_at,
            "updated_at": order.updated_at,
        })

    return result


def order_response(db: Session, order: Order):
    return orders_response(db, [order])[0]


@router.post(
    "/checkout",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def checkout(
    data: CheckoutRequest,
    idempotency_key: str = Header(
        alias="Idempotency-Key",
        min_length=8,
        max_length=100,
    ),
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    phone = data.customer_phone.strip()
    fingerprint = None
    user_id = user.id
    db.rollback()

    try:
        cart_items = db.scalars(
            select(CartItem)
            .where(CartItem.user_id == user_id)
            .order_by(CartItem.id)
            .with_for_update()
        ).all()

        existing = db.scalar(
            select(Order).where(
                Order.user_id == user_id,
                Order.idempotency_key == idempotency_key,
            )
        )

        if existing:
            if existing.customer_phone != phone:
                raise HTTPException(409, "Idempotency key used with different data")
            if not cart_items:
                return order_response(db, existing)
            fingerprint = order_fingerprint(phone, cart_items)
            if existing.request_fingerprint != fingerprint:
                raise HTTPException(409, "Idempotency key used with different data")
            return order_response(db, existing)

        if not cart_items:
            raise HTTPException(409, "Cart is empty")

        fingerprint = order_fingerprint(phone, cart_items)

        order = Order(
            order_number=order_number(),
            user_id=user_id,
            idempotency_key=idempotency_key,
            request_fingerprint=fingerprint,
            status="pending",
            payment_method="cod",
            customer_phone=phone,
            total_amount=0,
            currency="EGP",
        )
        db.add(order)
        db.flush()

        total = 0

        for cart_item in cart_items:
            if cart_item.variant_id is not None:
                variant = db.get(ProductVariant, cart_item.variant_id)
                if variant is None or not variant.is_active:
                    raise HTTPException(409, "Cart variant is unavailable")

                product = db.get(Product, variant.product_id)
                if product is None or not product.is_active:
                    raise HTTPException(409, "Cart product is unavailable")

                if product.category_id == 1:
                    direction = variant.attributes.get("الاتجاه")
                    expected_sku = (
                        f"{product.sku}-R" if direction == "يمين"
                        else f"{product.sku}-L" if direction == "شمال"
                        else None
                    )

                    if (
                        direction not in {"يمين", "شمال"}
                        or variant.attributes != {"الاتجاه": direction}
                        or variant.sku != expected_sku
                    ):
                        raise HTTPException(
                            409,
                            "Cart contains a non-canonical armored door variant",
                        )

                target = ProductVariant
                target_id = variant.id
                old_stock = variant.stock_quantity
                unit_price = (
                    variant.price_override
                    if variant.price_override is not None
                    else product.price
                )
                sku = variant.sku
                attributes = variant.attributes
                product_id = product.id
                variant_id = variant.id

            else:
                product = db.get(Product, cart_item.product_id)
                if product is None or not product.is_active:
                    raise HTTPException(409, "Cart product is unavailable")

                if product.category_id == 1:
                    raise HTTPException(
                        409,
                        "Select an armored door direction before checkout",
                    )

                if product.variants:
                    raise HTTPException(
                        409,
                        "Select a variant for this product",
                    )

                target = Product
                target_id = product.id
                old_stock = product.stock_quantity
                unit_price = product.price
                sku = product.sku
                attributes = None
                product_id = product.id
                variant_id = None

            if unit_price <= 0:
                raise HTTPException(409, "Invalid product price")

            quantity = cart_item.quantity

            statement = (
                update(target)
                .where(
                    target.id == target_id,
                    target.is_active.is_(True),
                    target.stock_quantity >= quantity,
                )
                .values(
                    stock_quantity=target.stock_quantity - quantity
                )
                .returning(target.stock_quantity)
                .execution_options(synchronize_session=False)
            )

            new_stock = db.execute(statement).scalar_one_or_none()

            if new_stock is None:
                raise HTTPException(409, "Insufficient stock")

            old_stock = new_stock + quantity
            line_total = unit_price * quantity
            total += line_total

            db.add(
                OrderItem(
                    order_id=order.id,
                    product_id=product_id,
                    variant_id=variant_id,
                    product_name=product.name,
                    sku=sku,
                    variant_attributes=attributes,
                    unit_price=unit_price,
                    quantity=quantity,
                    line_total=line_total,
                )
            )

            db.add(
                InventoryMovement(
                    product_id=product_id if variant_id is None else None,
                    variant_id=variant_id,
                    movement_type="OUT",
                    quantity=quantity,
                    previous_quantity=old_stock,
                    new_quantity=old_stock - quantity,
                    reason=f"Order {order.order_number}",
                    reference=str(order.id),
                    created_by=user_id,
                )
            )

        order.total_amount = total

        for item in cart_items:
            db.delete(item)

        db.commit()
        db.refresh(order)

        return order_response(db, order)

    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()

        existing = db.scalar(
            select(Order).where(
                Order.user_id == user_id,
                Order.idempotency_key == idempotency_key,
            )
        )

        if (
            existing
            and fingerprint is not None
            and existing.request_fingerprint == fingerprint
        ):
            return order_response(db, existing)

        raise HTTPException(409, "Checkout conflict")
    except Exception:
        db.rollback()
        raise


@router.get("/mine", response_model=list[OrderResponse])
def my_orders(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    orders = db.scalars(
        select(Order)
        .where(Order.user_id == user.id)
        .order_by(Order.created_at.desc(), Order.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return orders_response(db, orders)


@router.get("", response_model=list[OrderResponse])
def admin_orders(
    order_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    statement = select(Order)

    if order_status is not None:
        if order_status not in {
            "pending", "confirmed", "processing",
            "completed", "cancelled",
        }:
            raise HTTPException(422, "Invalid order status")
        statement = statement.where(Order.status == order_status)

    orders = db.scalars(
        statement
        .order_by(Order.created_at.desc(), Order.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()

    return orders_response(db, orders)


@router.get("/{order_id}", response_model=OrderResponse)
def get_order(
    order_id: int,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    order = load_order(db, order_id)

    is_admin = "admin" in user.roles
    if order.user_id != user.id and not is_admin:
        raise HTTPException(404, "Order not found")

    return order_response(db, order)


@router.patch("/{order_id}/status", response_model=OrderResponse)
def update_order_status(
    order_id: int,
    data: OrderStatusUpdate,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    admin_id = admin.id
    db.rollback()

    try:
        order = load_order(db, order_id)

        transitions = {
            "pending": {"confirmed", "cancelled"},
            "confirmed": {"processing", "cancelled"},
            "processing": {"completed", "cancelled"},
            "completed": set(),
            "cancelled": set(),
        }

        if data.status not in transitions.get(order.status, set()):
            raise HTTPException(409, "Invalid order status transition")

        if data.status == "cancelled":
            now = datetime.now(UTC)
            reason = data.cancellation_reason.strip() if data.cancellation_reason and data.cancellation_reason.strip() else "Cancelled by administrator"
            claim = db.execute(
                update(Order)
                .where(Order.id == order.id, Order.status == order.status, Order.stock_restored_at.is_(None))
                .values(status="cancelled", stock_restored_at=now, cancellation_reason=reason)
                .execution_options(synchronize_session=False)
            )
            if claim.rowcount != 1:
                raise HTTPException(409, "Order already cancelled or changed")

            items = db.scalars(
                select(OrderItem)
                .where(OrderItem.order_id == order.id)
                .order_by(OrderItem.id)
            ).all()

            for item in items:
                if item.variant_id is not None:
                    target = ProductVariant
                    target_id = item.variant_id
                else:
                    target = Product
                    target_id = item.product_id

                if target_id is None:
                    raise HTTPException(409, "Order inventory target missing")

                result = db.execute(
                    update(target)
                    .where(target.id == target_id)
                    .values(stock_quantity=target.stock_quantity + item.quantity)
                    .returning(target.stock_quantity)
                    .execution_options(synchronize_session=False)
                )
                new_stock = result.scalar_one_or_none()
                if new_stock is None:
                    raise HTTPException(409, "Could not restore order stock")
                previous_stock = new_stock - item.quantity

                db.add(
                    InventoryMovement(
                        product_id=item.product_id if item.variant_id is None else None,
                        variant_id=item.variant_id,
                        movement_type="IN",
                        quantity=item.quantity,
                        previous_quantity=previous_stock,
                        new_quantity=new_stock,
                        reason=f"Order {order.order_number} cancelled",
                        reference=str(order.id),
                        created_by=admin_id,
                    )
                )

        else:
            order.status = data.status
        db.commit()
        db.refresh(order)
        return order_response(db, order)

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise
