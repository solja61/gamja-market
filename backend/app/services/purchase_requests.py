from uuid import UUID, uuid4

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import PurchaseRequest, User
from app.repositories import purchase_requests
from app.schemas.requests import PurchaseRequestCreate, PurchaseRequestOut


def _out(request: PurchaseRequest, application_count: int) -> PurchaseRequestOut:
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
    )


def create(db: Session, *, buyer: User, payload: PurchaseRequestCreate) -> PurchaseRequestOut:
    request = PurchaseRequest(id=uuid4(), buyer_id=buyer.id, status="OPEN", **payload.model_dump())
    try:
        purchase_requests.add(db, request)
        db.commit()
        db.refresh(request)
        return _out(request, 0)
    except SQLAlchemyError as error:
        db.rollback()
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def get(db: Session, request_id: UUID) -> PurchaseRequestOut | None:
    try:
        row = purchase_requests.get_by_id(db, request_id)
        return _out(*row) if row else None
    except SQLAlchemyError as error:
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error


def list_page(db: Session, **kwargs) -> tuple[list[PurchaseRequestOut], int]:
    try:
        rows = purchase_requests.list_requests(db, **kwargs)
        total = purchase_requests.count_requests(
            db, q=kwargs["q"], category=kwargs["category"], status=kwargs["status"]
        )
        return [_out(*row) for row in rows], total
    except SQLAlchemyError as error:
        raise AppError(
            503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요."
        ) from error
