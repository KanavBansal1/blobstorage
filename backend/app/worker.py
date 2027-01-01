"""RQ jobs: thumbnails for images and video posters.

Run with:  rq worker thumbnails --url $REDIS_URL
"""

import logging
import subprocess
import tempfile
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from app import storage
from app.db import SessionLocal
from app.models import File

log = logging.getLogger(__name__)
THUMB_PX = 480


def _image_thumb(src: Path, dst: Path) -> None:
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((THUMB_PX, THUMB_PX))
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
        im.save(dst, "WEBP", quality=80)


def _video_thumb(src: Path, dst: Path) -> None:
    frame = dst.with_suffix(".png")
    for seek in ("1", "0"):  # short clips may not have a frame at 1s
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-ss",
                seek,
                "-i",
                str(src),
                "-frames:v",
                "1",
                str(frame),
            ],
            check=False,
            timeout=120,
        )
        if frame.exists() and frame.stat().st_size > 0:
            break
    _image_thumb(frame, dst)


def make_thumbnail(file_id: str) -> str | None:
    with SessionLocal() as db:
        f = db.get(File, uuid.UUID(file_id))
        if not f or f.status != "ready":
            return None
        kind = f.content_type.split("/")[0]
        if kind not in ("image", "video") or f.content_type == "image/svg+xml":
            return None
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp, "src"), Path(tmp, "thumb.webp")
            storage.internal().download_file(storage.bucket(), f.object_key, str(src))
            try:
                (_image_thumb if kind == "image" else _video_thumb)(src, dst)
            except Exception:  # noqa: BLE001
                log.exception("thumbnail failed for %s", file_id)
                return None
            key = f"thumbs/{f.owner_id}/{f.id}.webp"
            storage.internal().upload_file(
                str(dst), storage.bucket(), key, ExtraArgs={"ContentType": "image/webp"}
            )
        f.thumbnail_key = key
        db.commit()
        return key
