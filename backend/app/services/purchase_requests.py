from uuid import UUID, uuid4

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import PurchaseRequest, User
from app.repositories import purchase_requests, request_photos
from app.schemas.request_photos import RequestPhotoOut
from app.schemas.requests import PurchaseRequestCreate, PurchaseRequestOut
from app.services import request_photos as photo_service


def _out(
    request: PurchaseRequest,
    application_count: int,
    photos: list[RequestPhotoOut] | None = None,
) -> PurchaseRequestOut:
    return PurchaseRequestOut(
        id=request.id,
        title=request.title,
        category=request.category,
        description=request.description,
        specs=request.specs,
        price_min=request.price_min,
        price_max=request.price_max,
        location=request.location,
        status=request.status,
        buyer_nickname=f"감자-{request.buyer_id.hex[:6].upper()}",
        application_count=application_count,
        created_at=request.created_at,
        image_url=photos[0].url if photos else None,
        photos=photos or None,
    )


def create(
    db: Session, *, buyer: User, payload: PurchaseRequestCreate, storage
) -> PurchaseRequestOut:
    attached = photo_service.validate_for_attachment(
        db, buyer_id=buyer.id, photo_ids=payload.photo_ids, storage=storage
    )
    request = PurchaseRequest(
        id=uuid4(), buyer_id=buyer.id, status="OPEN", **payload.model_dump(exclude={"photo_ids"})
    )
    try:
        purchase_requests.add(db, request)
        db.flush()
        now = request.created_at
        for position, photo in enumerate(attached):
            if (
                request_photos.attach(
                    db,
                    photo_id=photo.id,
                    uploader_id=buyer.id,
                    request_id=request.id,
                    position=position,
                    now=now,
                )
                != 1
            ):
                db.rollback()
                raise AppError(
                    422,
                    "VALIDATION_ERROR",
                    "입력 내용을 확인해 주세요.",
                    {f"photoIds.{position}": ["이미 등록에 사용된 사진이에요. 다시 올려 주세요."]},
                )
        db.commit()
        db.refresh(request)
        return _out(request, 0, photo_service.public_photos(attached, storage))
    except AppError:
        raise
    except SQLAlchemyError as error:
        db.rollback()
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def get(db: Session, request_id: UUID, *, storage) -> PurchaseRequestOut | None:
    try:
        row = purchase_requests.get_by_id(db, request_id)
        if not row:
            return None
        request, application_count = row
        photos = request_photos.list_for_request_ids(db, [request_id])
        return _out(request, application_count, photo_service.public_photos(photos, storage))
    except SQLAlchemyError as error:
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def list_page(db: Session, *, storage=None, **kwargs) -> tuple[list[PurchaseRequestOut], int]:
    try:
        rows = purchase_requests.list_requests(db, **kwargs)
        total = purchase_requests.count_requests(
            db, q=kwargs["q"], category=kwargs["category"], status=kwargs["status"]
        )
        by_request: dict[UUID, list] = {}
        for photo in request_photos.list_for_request_ids(db, [row[0].id for row in rows]):
            by_request.setdefault(photo.request_id, []).append(photo)
        return [
            _out(
                request,
                application_count,
                photo_service.public_photos(by_request.get(request.id, []), storage),
            )
            for request, application_count in rows
        ], total
    except SQLAlchemyError as error:
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
