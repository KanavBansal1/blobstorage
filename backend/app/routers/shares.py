import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import storage
from app.db import get_db
from app.deps import current_user
from app.models import Share, User
from app.ratelimit import limiter
from app.routers.files import get_owned_file
from app.schemas import PublicShareOut, ShareAccessIn, ShareIn, ShareOut, UrlOut
from app.security import hash_password, new_share_token, verify_password

router = APIRouter(prefix="/api", tags=["shares"])


def share_out(s: Share) -> ShareOut:
    return ShareOut(
        id=s.id,
        token=s.token,
        expires_at=s.expires_at,
        has_password=s.password_hash is not None,
        download_count=s.download_count,
        created_at=s.created_at,
    )


@router.get("/files/{file_id}/shares", response_model=list[ShareOut])
def list_shares(
    file_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    f = get_owned_file(db, user, file_id)
    return [share_out(s) for s in sorted(f.shares, key=lambda s: s.created_at, reverse=True)]


@router.post("/files/{file_id}/shares", response_model=ShareOut, status_code=201)
def create_share(
    file_id: uuid.UUID,
    body: ShareIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = get_owned_file(db, user, file_id)
    if f.status != "ready" or f.deleted_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only available files can be shared")
    s = Share(
        file_id=f.id,
        token=new_share_token(),
        password_hash=hash_password(body.password) if body.password else None,
        expires_at=(
            datetime.now(UTC) + timedelta(hours=body.expires_in_hours)
            if body.expires_in_hours
            else None
        ),
    )
    db.add(s)
    db.commit()
    return share_out(s)


@router.delete("/shares/{share_id}", status_code=204)
def revoke_share(
    share_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    s = db.get(Share, share_id)
    if not s or s.file.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Share not found")
    db.delete(s)
    db.commit()


# ---------------------------------------------------------------- public (no login)


def live_share(db: Session, token: str) -> Share:
    s = db.scalar(select(Share).where(Share.token == token))
    expired = s is not None and s.expires_at is not None and s.expires_at < datetime.now(UTC)
    if not s or expired or s.file.deleted_at is not None or s.file.status != "ready":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This link has expired or does not exist")
    return s


@router.get("/public/shares/{token}", response_model=PublicShareOut)
def public_share(token: str, db: Session = Depends(get_db)):
    s = live_share(db, token)
    return PublicShareOut(
        name=s.file.name,
        size=s.file.size,
        content_type=s.file.content_type,
        expires_at=s.expires_at,
        requires_password=s.password_hash is not None,
    )


@router.post("/public/shares/{token}/access", response_model=UrlOut)
@limiter.limit("20/minute")
def access_share(
    request: Request,
    token: str,
    body: ShareAccessIn,
    download: bool = False,
    db: Session = Depends(get_db),
):
    s = live_share(db, token)
    if s.password_hash and not verify_password(body.password or "", s.password_hash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Wrong password")
    if download:
        s.download_count += 1
        db.commit()
    return UrlOut(url=storage.presign_get(s.file.object_key, s.file.name, download))
