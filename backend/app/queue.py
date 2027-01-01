import logging
import uuid
from functools import lru_cache

from redis import Redis
from rq import Queue

from app.config import get_settings

log = logging.getLogger(__name__)


@lru_cache
def queue() -> Queue:
    return Queue("thumbnails", connection=Redis.from_url(get_settings().redis_url))


def enqueue_thumbnail(file_id: uuid.UUID) -> None:
    """Best effort: a missing thumbnail must never fail an upload."""
    if get_settings().env == "test":
        return
    try:
        queue().enqueue("app.worker.make_thumbnail", str(file_id), job_timeout=300)
    except Exception:  # noqa: BLE001
        log.exception("could not enqueue thumbnail for %s", file_id)
