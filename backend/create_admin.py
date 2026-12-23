import getpass

from sqlalchemy import select

from app.core.security import hash_password
from app.db.models import Role, User
from app.db.session import SessionLocal


email = input("Admin email: ").strip().lower()
full_name = input("Admin full name: ").strip()
password = getpass.getpass("Admin password: ")
confirm = getpass.getpass("Confirm password: ")

if not email or "@" not in email:
    raise SystemExit("Invalid email")

if len(full_name) < 2:
    raise SystemExit("Name must contain at least 2 characters")

if len(password) < 10 or len(password) > 128:
    raise SystemExit("Password must be between 10 and 128 characters")

if password != confirm:
    raise SystemExit("Passwords do not match")

with SessionLocal() as db:
    if db.scalar(select(User).where(User.email == email)):
        raise SystemExit("This email already exists. No changes made.")

    admin_role = db.scalar(
        select(Role).where(Role.name == "admin")
    )

    if admin_role is None:
        raise SystemExit("Admin role not found. Run the seed script first.")

    admin = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password(password),
        roles=[admin_role],
        is_active=True,
    )

    db.add(admin)
    db.commit()

    print("Admin account created successfully.")
    print("Email:", admin.email)
    print("Role: admin")
