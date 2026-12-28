from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.db.models import RefreshToken, Role, User
from app.db.session import get_db
from app.schemas import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)

@dataclass(frozen=True)
class AuthenticatedUser:
    id: int
    roles: tuple[str, ...]


router = APIRouter(prefix="/auth", tags=["Authentication"])
bearer = HTTPBearer(auto_error=False)


def unauthorized():
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid credentials or expired session",
        headers={"WWW-Authenticate": "Bearer"},
    )


def issue_tokens(db: Session, user: User) -> TokenResponse:
    refresh = create_refresh_token()

    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_refresh_token(refresh),
            expires_at=datetime.now(UTC)
            + timedelta(days=settings.refresh_token_days),
        )
    )

    return TokenResponse(
        access_token=create_access_token(
            user.id, [role.name for role in user.roles]
        ),
        refresh_token=refresh,
        expires_in=settings.access_token_minutes * 60,
    )


def user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        is_active=user.is_active,
        is_verified=user.is_verified,
        created_at=user.created_at,
        roles=[role.name for role in user.roles],
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> AuthenticatedUser:
    if credentials is None:
        raise unauthorized()

    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )

        if payload.get("type") != "access":
            raise unauthorized()

        user_id = int(payload["sub"])
        roles = payload.get("roles")

        if (
            not isinstance(roles, list)
            or any(not isinstance(role, str) for role in roles)
        ):
            raise unauthorized()

    except (jwt.InvalidTokenError, ValueError, KeyError, TypeError):
        raise unauthorized()

    return AuthenticatedUser(id=user_id, roles=tuple(roles))


def get_current_user_record(
    principal: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    user = db.get(User, principal.id)

    if user is None or not user.is_active:
        raise unauthorized()

    return user


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(data: RegisterRequest, db: Session = Depends(get_db)):
    email = str(data.email).strip().lower()

    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists",
        )

    customer_role = db.scalar(
        select(Role).where(Role.name == "customer")
    )

    if customer_role is None:
        raise HTTPException(
            status_code=503,
            detail="Account roles have not been initialized",
        )

    user = User(
        email=email,
        password_hash=hash_password(data.password),
        full_name=data.full_name.strip(),
        roles=[customer_role],
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return user_response(user)


@router.post("/login", response_model=TokenResponse)
def login(data: LoginRequest, db: Session = Depends(get_db)):
    email = str(data.email).strip().lower()

    user = db.scalar(select(User).where(User.email == email))

    if (
        user is None
        or not verify_password(data.password, user.password_hash)
        or not user.is_active
    ):
        raise unauthorized()

    tokens = issue_tokens(db, user)
    db.commit()

    return tokens


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    data: RefreshRequest,
    db: Session = Depends(get_db),
):
    token_hash = hash_refresh_token(data.refresh_token)

    old_token = db.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash
        )
    )

    if old_token is None or old_token.revoked_at is not None:
        raise unauthorized()

    expires_at = old_token.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)

    if expires_at <= datetime.now(UTC):
        raise unauthorized()

    user = db.get(User, old_token.user_id)

    if user is None or not user.is_active:
        raise unauthorized()

    old_token.revoked_at = datetime.now(UTC)

    new_tokens = issue_tokens(db, user)
    db.flush()

    new_hash = hash_refresh_token(new_tokens.refresh_token)
    new_record = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == new_hash)
    )

    if new_record is not None:
        old_token.replaced_by_id = new_record.id

    db.commit()

    return new_tokens


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    data: RefreshRequest,
    db: Session = Depends(get_db),
):
    token_hash = hash_refresh_token(data.refresh_token)

    token = db.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash
        )
    )

    if token is not None and token.revoked_at is None:
        token.revoked_at = datetime.now(UTC)
        db.commit()

    return None


@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user_record)):
    return user_response(user)
