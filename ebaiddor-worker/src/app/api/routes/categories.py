from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.routes.auth import AuthenticatedUser, get_current_user
from app.db.models import Category, Product
from app.db.session import get_db
from app.schemas import CategoryCreate, CategoryResponse, CategoryUpdate

router = APIRouter(prefix="/categories", tags=["Categories"])


def require_admin(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    if "admin" not in user.roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required",
        )
    return user


def validate_parent(
    db: Session,
    category_id: int | None,
    parent_id: int | None,
) -> None:
    if parent_id is None:
        return

    if category_id is not None and parent_id == category_id:
        raise HTTPException(status_code=400, detail="A category cannot be its own parent")

    parent = db.get(Category, parent_id)
    if parent is None:
        raise HTTPException(status_code=404, detail="Parent category not found")

    visited = set()
    current = parent

    while current is not None:
        if current.id in visited:
            raise HTTPException(status_code=400, detail="Category hierarchy contains a cycle")
        visited.add(current.id)

        if category_id is not None and current.id == category_id:
            raise HTTPException(
                status_code=400,
                detail="A category cannot be moved under one of its descendants",
            )

        current = db.get(Category, current.parent_id) if current.parent_id else None



@router.get("/admin/all", response_model=list[CategoryResponse])
def admin_list_all_categories(
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    query = select(Category).order_by(Category.sort_order, Category.name)
    return db.scalars(query).all()


@router.get("", response_model=list[CategoryResponse])
def list_categories(
    db: Session = Depends(get_db),
    parent_id: int | None = Query(default=None, gt=0),
):
    query = select(Category).where(Category.is_active.is_(True))

    if parent_id is not None:
        query = query.where(Category.parent_id == parent_id)
    else:
        query = query.where(Category.parent_id.is_(None))

    query = query.order_by(Category.sort_order, Category.name)
    return db.scalars(query).all()


@router.get("/{category_id}", response_model=CategoryResponse)
def get_category(category_id: int, db: Session = Depends(get_db)):
    category = db.get(Category, category_id)

    if category is None or not category.is_active:
        raise HTTPException(status_code=404, detail="Category not found")

    return category


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category(
    data: CategoryCreate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    existing = db.scalar(select(Category).where(Category.slug == data.slug))
    if existing:
        raise HTTPException(status_code=409, detail="Category slug already exists")

    validate_parent(db, None, data.parent_id)

    category = Category(**data.model_dump())
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@router.patch("/{category_id}", response_model=CategoryResponse)
def update_category(
    category_id: int,
    data: CategoryUpdate,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    category = db.get(Category, category_id)
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")

    changes = data.model_dump(exclude_unset=True)

    if "slug" in changes and changes["slug"] != category.slug:
        existing = db.scalar(
            select(Category).where(
                Category.slug == changes["slug"],
                Category.id != category_id,
            )
        )
        if existing:
            raise HTTPException(status_code=409, detail="Category slug already exists")

    if "parent_id" in changes:
        validate_parent(db, category_id, changes["parent_id"])

    for field, value in changes.items():
        setattr(category, field, value)

    db.commit()
    db.refresh(category)
    return category


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category(
    category_id: int,
    db: Session = Depends(get_db),
    _: AuthenticatedUser = Depends(require_admin),
):
    category = db.get(Category, category_id)
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")

    has_children = db.scalar(
        select(Category.id).where(Category.parent_id == category_id).limit(1)
    )
    if has_children is not None:
        raise HTTPException(
            status_code=409,
            detail="Move or delete child categories before deleting this category",
        )

    has_products = db.scalar(
        select(Product.id)
        .where(
            (Product.category_id == category_id)
            | Product.categories.any(Category.id == category_id)
        )
        .limit(1)
    )
    if has_products is not None:
        raise HTTPException(
            status_code=409,
            detail="Remove this category from all products before deleting it",
        )

    db.delete(category)
    db.commit()
    return None
