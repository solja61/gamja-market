from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db.models import RequestPhoto


def add(db: Session, photo: RequestPhoto) -> None:
    db.add(photo)


def count_for_uploader_since(db: Session, uploader_id: UUID, since: datetime) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(RequestPhoto)
            .where(RequestPhoto.uploader_id == uploader_id, RequestPhoto.created_at >= since)
        )
        or 0
    )


def get_for_uploader(db: Session, uploader_id: UUID, photo_ids: list[UUID]) -> list[RequestPhoto]:
    return list(
        db.scalars(
            select(RequestPhoto).where(
                RequestPhoto.uploader_id == uploader_id, RequestPhoto.id.in_(photo_ids)
            )
        )
    )


def attach(
    db: Session,
    *,
    photo_id: UUID,
    uploader_id: UUID,
    request_id: UUID,
    position: int,
    now: datetime,
) -> int:
    result = db.execute(
        update(RequestPhoto)
        .where(
            RequestPhoto.id == photo_id,
            RequestPhoto.uploader_id == uploader_id,
            RequestPhoto.status == "PENDING",
            RequestPhoto.request_id.is_(None),
        )
        .values(status="ATTACHED", request_id=request_id, position=position, attached_at=now)
    )
    return int(result.rowcount or 0)


def list_for_request_ids(db: Session, request_ids: list[UUID]) -> list[RequestPhoto]:
    if not request_ids:
        return []
    return list(
        db.scalars(
            select(RequestPhoto)
            .where(RequestPhoto.request_id.in_(request_ids), RequestPhoto.status == "ATTACHED")
            .order_by(RequestPhoto.request_id, RequestPhoto.position)
        )
    )


def delete_by_ids(db: Session, photo_ids: list[UUID]) -> int:
    if not photo_ids:
        return 0
    result = db.execute(RequestPhoto.__table__.delete().where(RequestPhoto.id.in_(photo_ids)))
    return int(result.rowcount or 0)
