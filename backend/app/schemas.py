import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterIn(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    name: str
    quota_bytes: int
    used_bytes: int
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class FolderIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: uuid.UUID | None = None


class FolderPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: uuid.UUID | None = None
    move: bool = False  # set true to apply parent_id (which may be null = root)


class FolderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    parent_id: uuid.UUID | None
    created_at: datetime


class FileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    size: int
    content_type: str
    folder_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None
    thumbnail_url: str | None = None


class FilePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    folder_id: uuid.UUID | None = None
    move: bool = False


class ListingOut(BaseModel):
    folder: FolderOut | None
    breadcrumbs: list[FolderOut]
    folders: list[FolderOut]
    files: list[FileOut]


class UploadInitIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    size: int = Field(gt=0)
    content_type: str = Field(default="application/octet-stream", max_length=255)
    folder_id: uuid.UUID | None = None


class PartUrl(BaseModel):
    part_number: int
    url: str


class UploadInitOut(BaseModel):
    file_id: uuid.UUID
    mode: str  # "single" | "multipart"
    url: str | None = None
    part_size: int | None = None
    parts: list[PartUrl] = []


class CompletedPart(BaseModel):
    part_number: int
    etag: str


class UploadCompleteIn(BaseModel):
    parts: list[CompletedPart] = []


class UrlOut(BaseModel):
    url: str


class ShareIn(BaseModel):
    expires_in_hours: int | None = Field(default=24, ge=1, le=24 * 365)
    password: str | None = Field(default=None, max_length=128)


class ShareOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    token: str
    expires_at: datetime | None
    has_password: bool
    download_count: int
    created_at: datetime


class PublicShareOut(BaseModel):
    name: str
    size: int
    content_type: str
    expires_at: datetime | None
    requires_password: bool


class ShareAccessIn(BaseModel):
    password: str | None = None
