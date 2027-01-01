from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser, get_current_user
from app.db.models import CartItem, Product, ProductVariant, User
from app.db.session import get_db
from app.schemas import (
    CartItemCreate,
    CartItemUpdate,
    CartMergeRequest,
    CartResponse,
)

router = APIRouter(prefix="/cart", tags=["Cart"])


def resolve_target(db: Session, product_id: int | None, variant_id: int | None):
    if variant_id is not None:
        variant = db.get(ProductVariant, variant_id)
        if variant is None or not variant.is_active:
            raise HTTPException(404, "Active variant not found")

        product = db.get(Product, variant.product_id)
        if product is None or not product.is_active:
            raise HTTPException(404, "Active product not found")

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
                    "Select a valid canonical armored door direction",
                )

        return product, variant

    product = db.get(Product, product_id)
    if product is None or not product.is_active:
        raise HTTPException(404, "Active product not found")

    if product.category_id == 1:
        raise HTTPException(
            409, "Select an armored door direction before adding it to the cart"
        )

    if product.variants:
        raise HTTPException(
            409, "Select a product variant instead of the base product"
        )

    return product, None


def find_cart_item(
    db: Session, user_id: int, product_id: int | None, variant_id: int | None
):
    query = select(CartItem).where(
        CartItem.user_id == user_id,
        CartItem.product_id == product_id,
        CartItem.variant_id == variant_id,
    )
    return db.scalar(query)


def cart_item_response(item: CartItem, variant: ProductVariant | None, product: Product):
    stock = variant.stock_quantity if variant else product.stock_quantity
    price = (
        variant.price_override
        if variant and variant.price_override is not None
        else product.price
    )
    active = product.is_active and (
        variant.is_active if item.variant_id and variant else not item.variant_id
    )

    return {
        "id": item.id,
        "product_id": item.product_id,
        "variant_id": item.variant_id,
        "quantity": item.quantity,
        "product_name": product.name,
        "sku": variant.sku if variant else product.sku,
        "unit_price": price,
        "stock_quantity": stock,
        "is_available": bool(active and stock >= item.quantity),
    }


def get_cart_response(db: Session, user_id: int):
    rows = db.execute(
        select(CartItem, ProductVariant, Product)
        .outerjoin(ProductVariant, CartItem.variant_id == ProductVariant.id)
        .join(
            Product,
            Product.id == func.coalesce(
                ProductVariant.product_id,
                CartItem.product_id,
            ),
        )
        .where(CartItem.user_id == user_id)
        .order_by(CartItem.created_at, CartItem.id)
    ).all()

    result = [
        cart_item_response(item, variant, product)
        for item, variant, product in rows
    ]
    total = sum(item["unit_price"] * item["quantity"] for item in result)

    return CartResponse(items=result, total_amount=total)


@router.get("", response_model=CartResponse)
def get_cart(
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    return get_cart_response(db, user.id)


def add_cart_item(
    db: Session,
    user_id: int,
    product_id: int | None,
    variant_id: int | None,
    quantity: int,
):
    resolve_target(db, product_id, variant_id)

    item = find_cart_item(db, user_id, product_id, variant_id)

    if item:
        if item.quantity + quantity > 999:
            raise HTTPException(422, "Maximum quantity per item is 999")
        item.quantity += quantity
    else:
        item = CartItem(
            user_id=user_id,
            product_id=product_id,
            variant_id=variant_id,
            quantity=quantity,
        )
        db.add(item)

    return item


@router.post("/items", response_model=CartResponse, status_code=201)
def add_item(
    data: CartItemCreate,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    try:
        add_cart_item(
            db, user.id, data.product_id, data.variant_id, data.quantity
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Cart item conflict")

    return get_cart_response(db, user.id)


@router.patch("/items/{item_id}", response_model=CartResponse)
def update_item(
    item_id: int,
    data: CartItemUpdate,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    item = db.scalar(
        select(CartItem).where(
            CartItem.id == item_id,
            CartItem.user_id == user.id,
        )
    )
    if item is None:
        raise HTTPException(404, "Cart item not found")

    resolve_target(db, item.product_id, item.variant_id)

    item.quantity = data.quantity
    db.commit()
    return get_cart_response(db, user.id)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_item(
    item_id: int,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    item = db.scalar(
        select(CartItem).where(
            CartItem.id == item_id,
            CartItem.user_id == user.id,
        )
    )
    if item is None:
        raise HTTPException(404, "Cart item not found")

    db.delete(item)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/merge", response_model=CartResponse)
def merge_guest_cart(
    data: CartMergeRequest,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    try:
        for entry in data.items:
            add_cart_item(
                db,
                user.id,
                entry.product_id,
                entry.variant_id,
                entry.quantity,
            )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Cart merge conflict")

    return get_cart_response(db, user.id)
