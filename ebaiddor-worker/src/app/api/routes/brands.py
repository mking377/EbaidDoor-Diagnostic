from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser
from app.api.routes.categories import require_admin
from app.db.models import Brand, Product, User
from app.db.session import get_db
from app.schemas import BrandCreate, BrandResponse, BrandUpdate

router = APIRouter(prefix="/brands", tags=["Brands"])



@router.get("/admin/all", response_model=list[BrandResponse])
def admin_list_all_brands(
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    query = select(Brand).order_by(Brand.name)
    return db.scalars(query).all()


@router.get("", response_model=list[BrandResponse])
def list_brands(db: Session = Depends(get_db)):
    query = (
        select(Brand)
        .where(Brand.is_active.is_(True))
        .order_by(Brand.name)
    )
    return db.scalars(query).all()


@router.get("/{brand_id}", response_model=BrandResponse)
def get_brand(brand_id: int, db: Session = Depends(get_db)):
    brand = db.get(Brand, brand_id)
    if brand is None or not brand.is_active:
        raise HTTPException(status_code=404, detail="Brand not found")
    return brand


@router.post(
    "",
    response_model=BrandResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_brand(
    data: BrandCreate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    existing = db.scalar(select(Brand.id).where(Brand.slug == data.slug))
    if existing is not None:
        raise HTTPException(status_code=409, detail="Brand slug already exists")

    brand = Brand(**data.model_dump())
    db.add(brand)
    try:
        db.commit()
        db.refresh(brand)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Brand slug already exists")
    return brand


@router.patch("/{brand_id}", response_model=BrandResponse)
def update_brand(
    brand_id: int,
    data: BrandUpdate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    brand = db.get(Brand, brand_id)
    if brand is None:
        raise HTTPException(status_code=404, detail="Brand not found")

    changes = data.model_dump(exclude_unset=True)
    if "slug" in changes and changes["slug"] != brand.slug:
        existing = db.scalar(
            select(Brand.id).where(
                Brand.slug == changes["slug"],
                Brand.id != brand_id,
            )
        )
        if existing is not None:
            raise HTTPException(status_code=409, detail="Brand slug already exists")

    for field, value in changes.items():
        setattr(brand, field, value)

    try:
        db.commit()
        db.refresh(brand)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Brand data conflicts with existing data")
    return brand


@router.delete("/{brand_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_brand(
    brand_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    brand = db.get(Brand, brand_id)
    if brand is None:
        raise HTTPException(status_code=404, detail="Brand not found")

    used = db.scalar(
        select(Product.id).where(Product.brand_id == brand_id).limit(1)
    )
    if used is not None:
        raise HTTPException(
            status_code=409,
            detail="Brand is assigned to products. Deactivate it instead.",
        )

    db.delete(brand)
    db.commit()
    return None
