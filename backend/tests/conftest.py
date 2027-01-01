"""Tests run against a real Postgres and MinIO (docker compose up -d), in a separate
database and bucket so they never touch development data."""

import os

os.environ.setdefault("ENV", "test")
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://blob:blob@localhost:55440/blobstorage_test"
)
os.environ.setdefault("S3_BUCKET", "blobstore-test")
# Tests upload straight to MinIO, so presigned URLs are signed for MinIO itself.
os.environ.setdefault(
    "S3_PUBLIC_ENDPOINT", os.environ.get("S3_INTERNAL_ENDPOINT", "http://localhost:9400")
)
os.environ.setdefault("MULTIPART_THRESHOLD_BYTES", str(6 * 1024 * 1024))
os.environ.setdefault("PART_SIZE_BYTES", str(5 * 1024 * 1024))
os.environ.setdefault("DEFAULT_QUOTA_BYTES", str(20 * 1024 * 1024))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

url = make_url(os.environ["DATABASE_URL"])
admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
with admin.connect() as conn:
    if not conn.scalar(text("select 1 from pg_database where datname = :d"), {"d": url.database}):
        conn.execute(text(f'create database "{url.database}"'))
admin.dispose()

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def clean_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def register(client: TestClient, email: str = "a@example.com") -> dict:
    r = client.post(
        "/api/auth/register", json={"email": email, "name": "A", "password": "password123"}
    )
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def auth(client):
    return register(client)
