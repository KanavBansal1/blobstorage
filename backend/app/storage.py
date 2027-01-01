"""MinIO access through the S3 API.

Two clients: `internal` talks to MinIO directly (server-side operations), `public` only
signs URLs for the origin the browser sees. Signing is offline, so the public endpoint
never has to be reachable from the API container.
"""

from functools import lru_cache
from urllib.parse import quote

import boto3
from botocore.client import BaseClient
from botocore.config import Config
from botocore.exceptions import ClientError

from app.config import get_settings


def _client(endpoint: str) -> BaseClient:
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=s.s3_access_key,
        aws_secret_access_key=s.s3_secret_key,
        region_name=s.s3_region,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


@lru_cache
def internal() -> BaseClient:
    return _client(get_settings().s3_internal_endpoint)


@lru_cache
def public() -> BaseClient:
    return _client(get_settings().s3_public_endpoint)


def bucket() -> str:
    return get_settings().s3_bucket


def ensure_bucket() -> None:
    try:
        internal().head_bucket(Bucket=bucket())
    except ClientError:
        internal().create_bucket(Bucket=bucket())


def presign_put(key: str, content_type: str) -> str:
    return public().generate_presigned_url(
        "put_object",
        Params={"Bucket": bucket(), "Key": key, "ContentType": content_type},
        ExpiresIn=get_settings().presign_seconds,
    )


def presign_get(key: str, filename: str | None = None, download: bool = False) -> str:
    params: dict = {"Bucket": bucket(), "Key": key}
    if filename:
        disposition = "attachment" if download else "inline"
        params["ResponseContentDisposition"] = f"{disposition}; filename*=UTF-8''{quote(filename)}"
    return public().generate_presigned_url(
        "get_object", Params=params, ExpiresIn=get_settings().presign_seconds
    )


def create_multipart(key: str, content_type: str) -> str:
    resp = internal().create_multipart_upload(Bucket=bucket(), Key=key, ContentType=content_type)
    return resp["UploadId"]


def presign_part(key: str, upload_id: str, part_number: int) -> str:
    return public().generate_presigned_url(
        "upload_part",
        Params={
            "Bucket": bucket(),
            "Key": key,
            "UploadId": upload_id,
            "PartNumber": part_number,
        },
        ExpiresIn=get_settings().presign_seconds * 6,
    )


def complete_multipart(key: str, upload_id: str, parts: list[dict]) -> None:
    internal().complete_multipart_upload(
        Bucket=bucket(),
        Key=key,
        UploadId=upload_id,
        MultipartUpload={
            "Parts": [{"PartNumber": p["part_number"], "ETag": p["etag"]} for p in parts]
        },
    )


def abort_multipart(key: str, upload_id: str) -> None:
    try:
        internal().abort_multipart_upload(Bucket=bucket(), Key=key, UploadId=upload_id)
    except ClientError:
        pass


def head(key: str) -> dict | None:
    try:
        return internal().head_object(Bucket=bucket(), Key=key)
    except ClientError:
        return None


def delete(*keys: str | None) -> None:
    objs = [{"Key": k} for k in keys if k]
    if objs:
        internal().delete_objects(Bucket=bucket(), Delete={"Objects": objs, "Quiet": True})
