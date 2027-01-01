"""Periodic clean-up: empty old trash and drop uploads that were never finished."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app import storage
from app.config import get_settings
from app.db import SessionLocal
from app.models import File
from app.routers.files import purge

log = logging.getLogger(__name__)


def run_cleanup() -> tuple[int, int]:
    now = datetime.now(UTC)
    trash_cutoff = now - timedelta(days=get_settings().trash_retention_days)
    stale_cutoff = now - timedelta(hours=24)
    with SessionLocal() as db:
        old = list(
            db.scalars(
                select(File).where(File.deleted_at.is_not(None), File.deleted_at < trash_cutoff)
            )
        )
        for f in old:
            purge(db, f)
        stale = list(
            db.scalars(select(File).where(File.status == "pending", File.created_at < stale_cutoff))
        )
        for f in stale:
            if f.upload_id:
                storage.abort_multipart(f.object_key, f.upload_id)
            storage.delete(f.object_key)
            db.delete(f)
        db.commit()
    if old or stale:
        log.info("cleanup: purged %d trashed, %d stale uploads", len(old), len(stale))
    return len(old), len(stale)
