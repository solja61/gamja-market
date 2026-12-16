from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import RequestPhoto, User
from app.repositories import request_photos
from app.schemas.request_photos import (
    MAX_PHOTO_BYTES,
    PhotoTicketCreate,
    PhotoTicketOut,
    RequestPhotoOut,
)

_EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
_MAGIC = {
    "image/jpeg": lambda value: value.startswith(b"\xff\xd8\xff"),
    "image/png": lambda value: value.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda value: (
        len(value) >= 12 and value[:4] == b"RIFF" and value[8:12] == b"WEBP"
    ),
}


def _unavailable(message: str) -> AppError:
    return AppError(503, "STORAGE_UNAVAILABLE", message)


def _storage_message() -> AppError:
    return _unavailable("사진을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.")


def create_ticket(
    db: Session, *, buyer: User, payload: PhotoTicketCreate, storage
) -> PhotoTicketOut:
    if storage is None:
        raise _unavailable("지금은 사진을 올릴 수 없어요. 잠시 후 다시 시도해 주세요.")
    now = datetime.now(UTC)
    try:
        if request_photos.count_for_uploader_since(db, buyer.id, now - timedelta(hours=24)) >= 30:
            error = AppError(
                429, "RATE_LIMITED", "사진을 너무 많이 올렸어요. 잠시 후 다시 시도해 주세요."
            )
            error.retry_after = str(24 * 60 * 60)
            raise error
        photo_id = uuid4()
        photo = RequestPhoto(
            id=photo_id,
            uploader_id=buyer.id,
            storage_path=f"requests/{photo_id}.{_EXTENSIONS[payload.content_type]}",
            content_type=payload.content_type,
            size_bytes=payload.size,
            status="PENDING",
            expires_at=now + timedelta(hours=24),
        )
        request_photos.add(db, photo)
        db.commit()
    except AppError:
        raise
    except SQLAlchemyError as error:
        db.rollback()
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
    try:
        upload_url = storage.create_signed_upload(photo.storage_path, photo.content_type)
    except Exception as error:
        try:
            db.delete(photo)
            db.commit()
        except SQLAlchemyError:
            db.rollback()
        raise _unavailable("지금은 사진을 올릴 수 없어요. 잠시 후 다시 시도해 주세요.") from error
    return PhotoTicketOut(
        id=photo.id,
        upload_url=upload_url,
        upload_headers={"Content-Type": photo.content_type, "x-upsert": "false"},
        expires_at=min(photo.expires_at, now + timedelta(hours=2)),
    )


def validate_for_attachment(
    db: Session, *, buyer_id: UUID, photo_ids: list[UUID], storage
) -> list[RequestPhoto]:
    if not photo_ids:
        return []
    now = datetime.now(UTC)
    try:
        found = {
            photo.id: photo for photo in request_photos.get_for_uploader(db, buyer_id, photo_ids)
        }
    except SQLAlchemyError as error:
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
    valid: list[RequestPhoto] = []
    fields: dict[str, list[str]] = {}
    for index, photo_id in enumerate(photo_ids):
        photo = found.get(photo_id)
        if photo is None or photo.expires_at <= now:
            fields[f"photoIds.{index}"] = ["사진을 찾을 수 없어요. 다시 올려 주세요."]
        elif photo.status != "PENDING" or photo.request_id is not None:
            fields[f"photoIds.{index}"] = ["이미 등록에 사용된 사진이에요. 다시 올려 주세요."]
        else:
            valid.append(photo)
    if fields:
        raise AppError(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", fields)
    if storage is None:
        raise _storage_message()
    for index, photo in enumerate(valid):
        try:
            stored = storage.stat(photo.storage_path)
            if stored is None:
                fields[f"photoIds.{index}"] = ["사진 업로드가 끝나지 않았어요. 다시 올려 주세요."]
                continue
            prefix = storage.read_prefix(photo.storage_path, 16)
        except Exception as error:
            raise _storage_message() from error
        if (
            stored.size > MAX_PHOTO_BYTES
            or stored.content_type != photo.content_type
            or not _MAGIC[photo.content_type](prefix)
        ):
            fields[f"photoIds.{index}"] = ["사진 파일을 확인할 수 없어요. 다시 올려 주세요."]
    if fields:
        raise AppError(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", fields)
    return valid


def public_photos(photos: list[RequestPhoto], storage) -> list[RequestPhotoOut]:
    if storage is None:
        return []
    return [
        RequestPhotoOut(id=photo.id, url=storage.public_url(photo.storage_path)) for photo in photos
    ]
