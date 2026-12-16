from datetime import UTC, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_PHOTO_BYTES = 5_242_880


class PhotoTicketCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, populate_by_name=True)

    content_type: str = Field(validation_alias="contentType", serialization_alias="contentType")
    size: int

    @field_validator("content_type")
    @classmethod
    def content_type_allowed(cls, value: str) -> str:
        if value not in ALLOWED_CONTENT_TYPES:
            raise ValueError("JPG, PNG, WEBP 사진만 올릴 수 있어요.")
        return value

    @field_validator("size")
    @classmethod
    def size_allowed(cls, value: int) -> int:
        if type(value) is not int or not 1 <= value <= MAX_PHOTO_BYTES:
            raise ValueError("사진은 한 장에 5MB 이하만 올릴 수 있어요.")
        return value


class PhotoTicketOut(BaseModel):
    id: UUID
    upload_url: str = Field(serialization_alias="uploadUrl")
    upload_headers: dict[str, str] = Field(serialization_alias="uploadHeaders")
    expires_at: datetime = Field(serialization_alias="expiresAt")

    @field_validator("expires_at", mode="after")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class PhotoTicketEnvelope(BaseModel):
    photo: PhotoTicketOut


class RequestPhotoOut(BaseModel):
    id: UUID
    url: str
