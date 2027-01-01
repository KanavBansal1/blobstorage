import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text

from app import storage
from app.config import get_settings
from app.db import engine
from app.maintenance import run_cleanup
from app.ratelimit import limiter
from app.routers import auth, files, folders, shares

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("blobstorage")


async def cleanup_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(run_cleanup)
        except Exception:  # noqa: BLE001
            log.exception("cleanup failed")
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    storage.ensure_bucket()
    task = None if get_settings().env == "test" else asyncio.create_task(cleanup_loop())
    yield
    if task:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Blob Storage API", version="0.1.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in get_settings().cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth.router, files.router, folders.router, shares.router):
    app.include_router(r)


@app.get("/api/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    storage.internal().head_bucket(Bucket=storage.bucket())
    return {"status": "ok"}
