import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import current_user
from app.models import File, Folder, User
from app.routers.files import get_owned_folder
from app.schemas import FolderIn, FolderOut, FolderPatch

router = APIRouter(prefix="/api/folders", tags=["folders"])


def descendants(db: Session, user: User, root: uuid.UUID) -> list[uuid.UUID]:
    """The folder itself and every folder below it."""
    ids, frontier = [root], [root]
    while frontier:
        frontier = list(
            db.scalars(
                select(Folder.id).where(Folder.owner_id == user.id, Folder.parent_id.in_(frontier))
            )
        )
        ids.extend(frontier)
    return ids


@router.get("", response_model=list[FolderOut])
def all_folders(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Every folder the user has, for the move-to picker."""
    return db.scalars(select(Folder).where(Folder.owner_id == user.id).order_by(Folder.name)).all()


@router.post("", response_model=FolderOut, status_code=201)
def create_folder(
    body: FolderIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    get_owned_folder(db, user, body.parent_id)
    folder = Folder(owner_id=user.id, parent_id=body.parent_id, name=body.name.strip())
    db.add(folder)
    db.commit()
    return folder


@router.patch("/{folder_id}", response_model=FolderOut)
def patch_folder(
    folder_id: uuid.UUID,
    body: FolderPatch,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    folder = get_owned_folder(db, user, folder_id)
    if body.name is not None:
        folder.name = body.name.strip()
    if body.move:
        get_owned_folder(db, user, body.parent_id)
        if body.parent_id is not None and body.parent_id in descendants(db, user, folder.id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot move a folder into itself")
        folder.parent_id = body.parent_id
    db.commit()
    return folder


@router.delete("/{folder_id}", status_code=204)
def delete_folder(
    folder_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    """Removes the folder tree. Files inside go to the trash and are restored to the root."""
    folder = get_owned_folder(db, user, folder_id)
    ids = descendants(db, user, folder.id)
    db.execute(
        update(File)
        .where(File.owner_id == user.id, File.folder_id.in_(ids), File.deleted_at.is_(None))
        .values(deleted_at=datetime.now(UTC))
    )
    db.execute(update(File).where(File.folder_id.in_(ids)).values(folder_id=None))
    db.execute(delete(Folder).where(Folder.id.in_(ids)))
    db.commit()
