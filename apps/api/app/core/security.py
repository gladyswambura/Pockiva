"""Security utilities: JWT, hashing, current-user dependency."""

from __future__ import annotations

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.models import AdminMember, User

_pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
_bearer = HTTPBearer()


# ---------------------------------------------------------------------------
# Hashing
# ---------------------------------------------------------------------------

def hash_secret(value: str) -> str:
    return _pwd.hash(value)


def verify_secret(plain: str, hashed: str) -> bool:
    return _pwd.verify(plain, hashed)


def hash_token(token: str) -> str:
    """SHA-256 hash for storing refresh tokens."""
    return hashlib.sha256(token.encode()).hexdigest()


def generate_otp() -> str:
    """6-digit numeric OTP."""
    return f"{secrets.randbelow(1_000_000):06d}"


# ---------------------------------------------------------------------------
# JWT
# ---------------------------------------------------------------------------

def create_access_token(user_id: str) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=settings.access_token_expire_minutes)
    return jwt.encode(
        {"sub": user_id, "exp": expire, "type": "access"},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def create_refresh_token() -> str:
    """Opaque random token; stored as a hash in the DB."""
    return secrets.token_urlsafe(48)


def decode_access_token(token: str) -> str:
    """Returns user_id or raises 401."""
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        if payload.get("type") != "access":
            raise JWTError("wrong type")
        user_id: str = payload["sub"]
        return user_id
    except JWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc


# ---------------------------------------------------------------------------
# FastAPI dependency
# ---------------------------------------------------------------------------

async def get_current_user_id(
    creds: HTTPAuthorizationCredentials = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> str:
    user_id = decode_access_token(creds.credentials)
    user = await db.scalar(select(User).where(User.id == user_id))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    return user_id


async def get_current_admin_member(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> AdminMember:
    """Require an active admin invitation attached to this authenticated user."""
    member = await db.scalar(
        select(AdminMember).where(
            AdminMember.user_id == user_id,
            AdminMember.status == "active",
        )
    )
    if not member:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required.")
    return member


async def get_current_admin_user_id(
    member: AdminMember = Depends(get_current_admin_member),
) -> str:
    if not member.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin account is not activated.")
    return member.user_id


def require_admin_roles(*roles: str):
    async def check_role(
        member: AdminMember = Depends(get_current_admin_member),
    ) -> str:
        if member.role != "super_admin" and member.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin role does not allow this action.")
        if not member.user_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin account is not activated.")
        return member.user_id

    return check_role
