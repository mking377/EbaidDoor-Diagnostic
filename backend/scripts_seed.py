from sqlalchemy import select

from app.db.session import SessionLocal
from app.db.models import Role, Permission

roles = {
    "customer": "متجر العميل",
    "admin": "مدير المتجر",
    "staff": "موظف المتجر",
}

permissions = {
    "products.read": "عرض المنتجات",
    "products.manage": "إدارة المنتجات",
    "orders.read": "عرض الطلبات",
    "orders.manage": "إدارة الطلبات",
    "users.manage": "إدارة المستخدمين",
    "analytics.read": "عرض التحليلات",
}

with SessionLocal() as db:
    for name, description in roles.items():
        role = db.scalar(select(Role).where(Role.name == name))
        if role is None:
            db.add(Role(name=name, description=description))

    for code, description in permissions.items():
        permission = db.scalar(
            select(Permission).where(Permission.code == code)
        )
        if permission is None:
            db.add(Permission(code=code, description=description))

    db.commit()

print("Default roles and permissions are ready.")
