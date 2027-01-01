import io
import subprocess
import uuid

import httpx
from PIL import Image

from app import storage
from app.worker import make_thumbnail
from tests.test_api import upload


def test_image_thumbnail(client, auth):
    buf = io.BytesIO()
    Image.new("RGB", (1600, 900), (200, 40, 90)).save(buf, "JPEG")
    f = upload(client, auth, name="photo.jpg", data=buf.getvalue(), ctype="image/jpeg")
    key = make_thumbnail(f["id"])
    me = client.get("/api/auth/me", headers=auth).json()
    assert key == f"thumbs/{me['id']}/{f['id']}.webp"
    listed = client.get("/api/files", headers=auth).json()["files"][0]
    thumb = Image.open(io.BytesIO(httpx.get(listed["thumbnail_url"]).content))
    assert max(thumb.size) == 480


def test_video_thumbnail(client, auth, tmp_path):
    out = tmp_path / "clip.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=2:size=640x360:rate=10",
            "-pix_fmt",
            "yuv420p",
            str(out),
        ],
        check=True,
    )
    f = upload(client, auth, name="clip.mp4", data=out.read_bytes(), ctype="video/mp4")
    assert make_thumbnail(f["id"]) is not None
    assert storage.head(
        f"thumbs/{client.get('/api/auth/me', headers=auth).json()['id']}/{f['id']}.webp"
    )


def test_documents_get_no_thumbnail(client, auth):
    f = upload(client, auth)
    assert make_thumbnail(f["id"]) is None
    assert make_thumbnail(str(uuid.uuid4())) is None
