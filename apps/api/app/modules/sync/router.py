from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.models import UserBlob
from app.core.security import get_current_user_id

router = APIRouter(prefix="/sync", tags=["sync"])

Kind = Literal["journal", "planner"]
MAX_CIPHERTEXT_CHARS = 2_000_000


class BlobOut(BaseModel):
    ciphertext: str | None
    revision: int


class BlobIn(BaseModel):
    ciphertext: str = Field(min_length=1, max_length=MAX_CIPHERTEXT_CHARS)
    base_revision: int = Field(ge=0)


@router.get("/{kind}", response_model=BlobOut)
async def get_blob(
    kind: Kind,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> BlobOut:
    row = await db.get(UserBlob, (user_id, kind))
    return BlobOut(ciphertext=row.ciphertext if row else None, revision=row.revision if row else 0)


@router.put("/{kind}", response_model=BlobOut)
async def put_blob(
    kind: Kind,
    body: BlobIn,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> BlobOut:
    row = await db.get(UserBlob, (user_id, kind), with_for_update=True)
    current = row.revision if row else 0
    if body.base_revision != current:
        raise HTTPException(status_code=409, detail="revision_conflict")
    if row:
        row.ciphertext = body.ciphertext
        row.revision = current + 1
    else:
        row = UserBlob(user_id=user_id, kind=kind, ciphertext=body.ciphertext, revision=1)
        db.add(row)
    await db.commit()
    return BlobOut(ciphertext=None, revision=row.revision)


@router.delete("/{kind}", status_code=204)
async def delete_blob(
    kind: Kind,
    db: AsyncSession = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
) -> None:
    await db.execute(delete(UserBlob).where(UserBlob.user_id == user_id, UserBlob.kind == kind))
    await db.commit()
