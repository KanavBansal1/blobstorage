from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: str = "dev"
    database_url: str = "postgresql+psycopg://blob:blob@localhost:55440/blobstorage"
    redis_url: str = "redis://localhost:63400/0"

    # JWT
    jwt_secret: str = "change-me-in-production-please-32b"
    access_token_minutes: int = 15
    refresh_token_days: int = 30

    # S3 / MinIO. The API talks to MinIO on the internal endpoint; presigned URLs are signed
    # for the public origin the browser uses, which proxies /<bucket>/* to MinIO.
    s3_internal_endpoint: str = "http://localhost:9400"
    s3_public_endpoint: str = "http://localhost:5400"
    s3_access_key: str = "blobadmin"
    s3_secret_key: str = "blobadmin-secret"
    s3_bucket: str = "blobstore"
    s3_region: str = "us-east-1"

    # Limits
    default_quota_bytes: int = 5 * 1024**3  # 5 GB per user
    max_file_bytes: int = 2 * 1024**3  # 2 GB per file
    multipart_threshold_bytes: int = 50 * 1024**2  # files above 50 MB upload in parts
    part_size_bytes: int = 16 * 1024**2
    presign_seconds: int = 3600
    trash_retention_days: int = 30

    cors_origins: str = "http://localhost:5400"
    cookie_secure: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
