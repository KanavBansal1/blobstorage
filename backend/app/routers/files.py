import math
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app import storage
from app.config import get_settings
from app.db import get_db
from app.deps import current_user
from app.models import File, Folder, User
from app.queue import enqueue_thumbnail
from app.schemas import (
    FileOut,
    FilePatch,
    FolderOut,
    ListingOut,
    PartUrl,
    UploadCompleteIn,
    UploadInitIn,
    UploadInitOut,
    UrlOut,
)

router = APIRouter(prefix="/api", tags=["files"])

DOC_TYPES = (
    "application/pdf",
    "text/%",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.%",
    "application/vnd.ms-%",
    "application/vnd.oasis.opendocument.%",
    "application/rtf",
    "application/json",
)


def file_out(f: File) -> FileOut:
    out = FileOut.model_validate(f)
    if f.thumbnail_key:
        out.thumbnail_url = storage.presign_get(f.thumbnail_key)
    return out


def get_owned_file(db: Session, user: User, file_id: uuid.UUID) -> File:
    f = db.get(File, file_id)
    if not f or f.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return f


def get_owned_folder(db: Session, user: User, folder_id: uuid.UUID | None) -> Folder | None:
    if folder_id is None:
        return None
    folder = db.get(Folder, folder_id)
    if not folder or folder.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Folder not found")
    return folder


def breadcrumbs(db: Session, folder: Folder | None) -> list[FolderOut]:
    trail: list[FolderOut] = []
    while folder is not None:
        trail.append(FolderOut.model_validate(folder))
        folder = db.get(Folder, folder.parent_id) if folder.parent_id else None
    return list(reversed(trail))


@router.get("/files", response_model=ListingOut)
def list_files(
    folder_id: uuid.UUID | None = None,
    q: str | None = Query(default=None, max_length=200),
    type: str | None = Query(default=None, pattern="^(image|video|audio|document|other)$"),
    view: str = Query(default="browse", pattern="^(browse|recent|trash)$"),
    sort: str = Query(default="name", pattern="^(name|date|size)$"),
    order: str = Query(default="asc", pattern="^(asc|desc)$"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    folder = get_owned_folder(db, user, folder_id)
    stmt = select(File).where(File.owner_id == user.id, File.status == "ready")

    if view == "trash":
        stmt = stmt.where(File.deleted_at.is_not(None))
    else:
        stmt = stmt.where(File.deleted_at.is_(None))
    # Searching, filtering and "recent" look across every folder; browsing stays in one.
    scoped = view == "browse" and not q and not type
    if scoped:
        stmt = stmt.where(File.folder_id == folder_id)
    if q:
        stmt = stmt.where(File.name.ilike(f"%{q}%"))
    if type in ("image", "video", "audio"):
        stmt = stmt.where(File.content_type.like(f"{type}/%"))
    elif type == "document":
        stmt = stmt.where(or_(*[File.content_type.like(t) for t in DOC_TYPES]))
    elif type == "other":
        stmt = stmt.where(
            ~File.content_type.like("image/%"),
            ~File.content_type.like("video/%"),
            ~File.content_type.like("audio/%"),
            *[~File.content_type.like(t) for t in DOC_TYPES],
        )

    if view == "recent":
        stmt = stmt.order_by(File.created_at.desc()).limit(50)
    else:
        col = {"name": func.lower(File.name), "date": File.created_at, "size": File.size}[sort]
        stmt = stmt.order_by(col.desc() if order == "desc" else col.asc())

    folders: list[Folder] = []
    if scoped:
        fstmt = select(Folder).where(Folder.owner_id == user.id, Folder.parent_id == folder_id)
        folders = list(db.scalars(fstmt.order_by(func.lower(Folder.name))))

    return ListingOut(
        folder=FolderOut.model_validate(folder) if folder else None,
        breadcrumbs=breadcrumbs(db, folder),
        folders=[FolderOut.model_validate(f) for f in folders],
        files=[file_out(f) for f in db.scalars(stmt)],
    )


# ---------------------------------------------------------------- uploads


@router.post("/uploads", response_model=UploadInitOut, status_code=201)
def init_upload(
    body: UploadInitIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    s = get_settings()
    get_owned_folder(db, user, body.folder_id)
    if body.size > s.max_file_bytes:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"Files can be at most {s.max_file_bytes // 1024**2} MB",
        )
    pending = db.scalar(
        select(func.coalesce(func.sum(File.size), 0)).where(
            File.owner_id == user.id, File.status == "pending"
        )
    )
    if user.used_bytes + pending + body.size > user.quota_bytes:
        raise HTTPException(status.HTTP_507_INSUFFICIENT_STORAGE, "Not enough storage left")

    file_id = uuid.uuid4()
    key = f"users/{user.id}/{file_id}"
    content_type = body.content_type or "application/octet-stream"
    f = File(
        id=file_id,
        owner_id=user.id,
        folder_id=body.folder_id,
        name=body.name,
        object_key=key,
        size=body.size,
        content_type=content_type,
        status="pending",
    )

    if body.size <= s.multipart_threshold_bytes:
        db.add(f)
        db.commit()
        return UploadInitOut(
            file_id=file_id, mode="single", url=storage.presign_put(key, content_type)
        )

    f.upload_id = storage.create_multipart(key, content_type)
    db.add(f)
    db.commit()
    count = math.ceil(body.size / s.part_size_bytes)
    parts = [
        PartUrl(part_number=n, url=storage.presign_part(key, f.upload_id, n))
        for n in range(1, count + 1)
    ]
    return UploadInitOut(
        file_id=file_id, mode="multipart", part_size=s.part_size_bytes, parts=parts
    )


@router.post("/uploads/{file_id}/complete", response_model=FileOut)
def complete_upload(
    file_id: uuid.UUID,
    body: UploadCompleteIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = get_owned_file(db, user, file_id)
    if f.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload already completed")
    if f.upload_id:
        if not body.parts:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Parts are required")
        parts = sorted((p.model_dump() for p in body.parts), key=lambda p: p["part_number"])
        try:
            storage.complete_multipart(f.object_key, f.upload_id, parts)
        except Exception as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Could not assemble upload") from exc

    meta = storage.head(f.object_key)
    if not meta:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file was not uploaded")
    actual = int(meta["ContentLength"])
    if actual != f.size:
        storage.delete(f.object_key)
        db.delete(f)
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Uploaded size does not match")

    f.status = "ready"
    f.upload_id = None
    db.execute(update(User).where(User.id == user.id).values(used_bytes=User.used_bytes + f.size))
    db.commit()
    enqueue_thumbnail(f.id)
    return file_out(f)


@router.delete("/uploads/{file_id}", status_code=204)
def abort_upload(
    file_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    f = get_owned_file(db, user, file_id)
    if f.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload already completed")
    if f.upload_id:
        storage.abort_multipart(f.object_key, f.upload_id)
    storage.delete(f.object_key)
    db.delete(f)
    db.commit()


# ---------------------------------------------------------------- file operations


@router.get("/files/{file_id}/url", response_model=UrlOut)
def file_url(
    file_id: uuid.UUID,
    download: bool = False,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = get_owned_file(db, user, file_id)
    if f.status != "ready":
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload not finished")
    return UrlOut(url=storage.presign_get(f.object_key, f.name, download))


@router.patch("/files/{file_id}", response_model=FileOut)
def patch_file(
    file_id: uuid.UUID,
    body: FilePatch,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = get_owned_file(db, user, file_id)
    if body.name is not None:
        f.name = body.name
    if body.move:
        get_owned_folder(db, user, body.folder_id)
        f.folder_id = body.folder_id
    db.commit()
    return file_out(f)


@router.delete("/files/{file_id}", status_code=204)
def trash_file(
    file_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    f = get_owned_file(db, user, file_id)
    if f.deleted_at is None:
        f.deleted_at = datetime.now(UTC)
        db.commit()


@router.post("/files/{file_id}/restore", response_model=FileOut)
def restore_file(
    file_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    f = get_owned_file(db, user, file_id)
    f.deleted_at = None
    db.commit()
    return file_out(f)


def purge(db: Session, f: File) -> None:
    """Delete a file for good: object, thumbnail, row, and its bytes from the owner's usage."""
    storage.delete(f.object_key, f.thumbnail_key)
    if f.status == "ready":
        db.execute(
            update(User)
            .where(User.id == f.owner_id)
            .values(used_bytes=func.greatest(User.used_bytes - f.size, 0))
        )
    db.delete(f)


@router.delete("/files/{file_id}/permanent", status_code=204)
def delete_forever(
    file_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    purge(db, get_owned_file(db, user, file_id))
    db.commit()


@router.delete("/trash", status_code=204)
def empty_trash(user: User = Depends(current_user), db: Session = Depends(get_db)):
    for f in db.scalars(select(File).where(File.owner_id == user.id, File.deleted_at.is_not(None))):
        purge(db, f)
    db.commit()
