from datetime import datetime
from typing import Literal
from pydantic import StrictInt

from pydantic import BaseModel, ConfigDict, EmailStr, Field, computed_field, model_validator, field_validator


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    full_name: str = Field(min_length=2, max_length=150)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=20, max_length=200)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    is_active: bool
    is_verified: bool
    created_at: datetime
    roles: list[str]


class CategoryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    name_en: str | None = Field(default=None, max_length=120)
    slug: str = Field(
        min_length=2,
        max_length=140,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    description: str | None = Field(default=None, max_length=1000)
    description_en: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    parent_id: int | None = Field(default=None, gt=0)
    is_active: bool = True
    sort_order: int = 0


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    name_en: str | None = Field(default=None, max_length=120)
    slug: str | None = Field(
        default=None,
        min_length=2,
        max_length=140,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    description: str | None = Field(default=None, max_length=1000)
    description_en: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    parent_id: int | None = Field(default=None, gt=0)
    is_active: bool | None = None
    sort_order: int | None = None


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    name_en: str | None
    slug: str
    description: str | None
    description_en: str | None
    image_url: str | None
    parent_id: int | None
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


class ProductCreate(BaseModel):
    category_id: int | None = Field(default=None, gt=0)
    category_ids: list[int] | None = Field(default=None, min_length=1)

    @field_validator("category_ids")
    @classmethod
    def validate_category_ids(cls, value):
        if value is not None:
            if any(item <= 0 for item in value):
                raise ValueError("Category IDs must be positive")
            if len(value) != len(set(value)):
                raise ValueError("Duplicate category IDs are not allowed")
        return value

    @model_validator(mode="after")
    def validate_categories(self):
        if self.category_id is None and not self.category_ids:
            raise ValueError("Provide category_id or category_ids")
        if self.category_ids and self.category_id is not None:
            if self.category_id != self.category_ids[0]:
                raise ValueError("category_id must match the first category_ids item")
        return self
    brand_id: int | None = Field(default=None, gt=0)
    name: str = Field(min_length=2, max_length=180)
    name_en: str | None = Field(default=None, max_length=180)
    slug: str | None = Field(
        default=None,
        max_length=200,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    currency: str = Field(default="EGP", pattern=r"^EGP$")
    description: str | None = Field(default=None, max_length=5000)
    description_en: str | None = Field(default=None, max_length=5000)
    price: StrictInt = Field(gt=0, le=999999999999)
    compare_at_price: StrictInt | None = Field(
        default=None, gt=0, le=999999999999
    )
    stock_quantity: StrictInt = Field(default=0, ge=0)
    image_url: str | None = Field(default=None, max_length=1000)
    is_active: bool = True


class ProductUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    category_id: int | None = Field(default=None, gt=0)
    category_ids: list[int] | None = Field(default=None, min_length=1)

    @field_validator("category_ids")
    @classmethod
    def validate_category_ids(cls, value):
        if value is not None:
            if any(item <= 0 for item in value):
                raise ValueError("Category IDs must be positive")
            if len(value) != len(set(value)):
                raise ValueError("Duplicate category IDs are not allowed")
        return value

    @model_validator(mode="after")
    def validate_categories(self):
        if self.category_ids is not None and self.category_id is not None:
            if self.category_id != self.category_ids[0]:
                raise ValueError("category_id must match the first category_ids item")
        return self
    brand_id: int | None = Field(default=None, gt=0)
    name: str | None = Field(default=None, min_length=2, max_length=180)
    name_en: str | None = Field(default=None, max_length=180)
    slug: str | None = Field(
        default=None,
        min_length=2,
        max_length=200,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    description: str | None = Field(default=None, max_length=5000)
    description_en: str | None = Field(default=None, max_length=5000)
    price: StrictInt | None = Field(
        default=None, gt=0, le=999999999999
    )
    compare_at_price: StrictInt | None = Field(
        default=None, gt=0, le=999999999999
    )
    image_url: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None


class ProductImageUpdate(BaseModel):
    alt_text: str | None = Field(default=None, max_length=300)
    is_primary: bool | None = None
    sort_order: int | None = Field(default=None, ge=0)


class ProductImageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int
    storage_key: str
    external_url: str | None = None
    original_filename: str
    content_type: str
    size_bytes: int
    width: int
    height: int
    alt_text: str | None
    is_primary: bool
    sort_order: int
    created_at: datetime

    @computed_field
    @property
    def url(self) -> str:
        from app.core.config import settings
        return self.external_url or f"{settings.media_url_prefix.rstrip('/')}/{self.storage_key}"


class ProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    category_id: int
    category_ids: list[int]
    brand_id: int | None
    name: str
    name_en: str | None
    slug: str
    sku: str
    description: str | None
    description_en: str | None
    price: int
    compare_at_price: int | None
    currency: str
    stock_quantity: int
    total_stock_quantity: int
    image_url: str | None
    images: list[ProductImageResponse] = Field(default_factory=list)
    is_active: bool
    created_at: datetime
    updated_at: datetime


class BrandCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=140, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    description: str | None = Field(default=None, max_length=1000)
    logo_url: str | None = Field(default=None, max_length=1000)
    is_active: bool = True


class BrandUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=120)
    slug: str | None = Field(default=None, min_length=2, max_length=140, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    description: str | None = Field(default=None, max_length=1000)
    logo_url: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None


class BrandResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    slug: str
    description: str | None
    logo_url: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


def _normalize_variant_attributes(value):
    if value is None:
        return value
    if not value or len(value) > 20:
        raise ValueError("Provide between 1 and 20 variant attributes")
    normalized = {}
    for key, item in value.items():
        clean_key = key.strip().casefold()
        clean_value = item.strip()
        if not clean_key or not clean_value or len(clean_key) > 80 or len(clean_value) > 120:
            raise ValueError("Attribute keys and values must be non-empty and within limits")
        if clean_key in normalized:
            raise ValueError("Duplicate attribute key after normalization")
        normalized[clean_key] = clean_value
    return normalized


class ProductVariantCreate(BaseModel):
    sku: str = Field(min_length=2, max_length=80)
    attributes: dict[str, str]
    price_override: StrictInt | None = Field(default=None, gt=0, le=999999999999)
    stock_quantity: StrictInt = Field(default=0, ge=0)
    is_active: bool = True

    @field_validator("attributes")
    @classmethod
    def validate_attributes(cls, value):
        return _normalize_variant_attributes(value)


class ProductVariantUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku: str | None = Field(default=None, min_length=2, max_length=80)
    attributes: dict[str, str] | None = None
    price_override: StrictInt | None = Field(default=None, gt=0, le=999999999999)
    is_active: bool | None = None

    @field_validator("attributes")
    @classmethod
    def validate_attributes(cls, value):
        return _normalize_variant_attributes(value)


class ProductVariantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    product_id: int
    sku: str
    attributes: dict[str, str]
    price_override: int | None
    stock_quantity: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class DirectionalStockAllocation(BaseModel):
    request_id: str = Field(
        min_length=36,
        max_length=36,
        pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
    )
    right_quantity: StrictInt = Field(default=0, ge=0)
    left_quantity: StrictInt = Field(default=0, ge=0)
    reason: str = Field(
        default="Manual allocation to door directions",
        min_length=3,
        max_length=500,
    )

    @model_validator(mode="after")
    def validate_allocation(self):
        if self.right_quantity + self.left_quantity <= 0:
            raise ValueError("At least one allocation quantity must be positive")
        return self


class DirectionalStockAdjustment(BaseModel):
    request_id: str = Field(
        min_length=36,
        max_length=36,
        pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
    )
    right_delta: StrictInt
    left_delta: StrictInt
    reason: str = Field(default="Manual directional stock adjustment", min_length=3, max_length=500)


class InventoryMovementCreate(BaseModel):
    product_id: int | None = Field(default=None, gt=0)
    variant_id: int | None = Field(default=None, gt=0)
    movement_type: Literal["IN", "OUT", "ADJUSTMENT"]
    quantity: StrictInt
    reason: str = Field(min_length=1, max_length=500)
    reference: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def validate_target(self):
        if (self.product_id is None) == (self.variant_id is None):
            raise ValueError("Provide exactly one of product_id or variant_id")
        return self


class InventoryMovementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int | None
    variant_id: int | None
    movement_type: str
    quantity: int
    previous_quantity: int
    new_quantity: int
    reason: str
    reference: str | None
    created_by: int
    created_at: datetime


class CartItemInput(BaseModel):
    product_id: int | None = Field(default=None, gt=0)
    variant_id: int | None = Field(default=None, gt=0)
    quantity: StrictInt = Field(gt=0, le=999)

    @model_validator(mode="after")
    def validate_target(self):
        if (self.product_id is None) == (self.variant_id is None):
            raise ValueError("Provide exactly one of product_id or variant_id")
        return self


class CartItemCreate(CartItemInput):
    pass


class CartItemUpdate(BaseModel):
    quantity: StrictInt = Field(gt=0, le=999)


class CartMergeRequest(BaseModel):
    items: list[CartItemInput] = Field(max_length=100)


class CartItemResponse(BaseModel):
    id: int
    product_id: int | None
    variant_id: int | None
    quantity: int
    product_name: str
    sku: str
    unit_price: int
    stock_quantity: int
    is_available: bool


class CartResponse(BaseModel):
    items: list[CartItemResponse]
    total_amount: int
    currency: str = "EGP"


class CheckoutRequest(BaseModel):
    customer_phone: str = Field(min_length=7, max_length=30)

    @field_validator("customer_phone")
    @classmethod
    def validate_customer_phone(cls, value):
        value = value.strip()
        if len(value) < 7 or len(value) > 30:
            raise ValueError("Phone must contain 7 to 30 characters")
        return value


class OrderItemResponse(BaseModel):
    id: int
    product_id: int | None
    variant_id: int | None
    product_name: str
    sku: str
    variant_attributes: dict | None
    unit_price: int
    quantity: int
    line_total: int


class OrderResponse(BaseModel):
    id: int
    order_number: str
    status: Literal[
        "pending", "confirmed", "processing", "completed", "cancelled"
    ]
    payment_method: Literal["cod"]
    customer_phone: str
    items: list[OrderItemResponse]
    total_amount: int
    currency: str
    cancellation_reason: str | None
    created_at: datetime
    updated_at: datetime


class OrderStatusUpdate(BaseModel):
    status: Literal[
        "confirmed", "processing", "completed", "cancelled"
    ]
    cancellation_reason: str | None = Field(default=None, max_length=500)
