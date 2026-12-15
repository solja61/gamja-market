from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db.models import PurchaseRequest


def add(db: Session, request: PurchaseRequest) -> PurchaseRequest:
    db.add(request)
    return request


def get_by_id(db: Session, request_id: UUID) -> PurchaseRequest | None:
    return db.scalar(select(PurchaseRequest).where(PurchaseRequest.id == request_id))


def _filters(q: str | None, category: str | None, status: str | None):
    filters = []
    if q:
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        filters.append(
            or_(
                PurchaseRequest.title.ilike(pattern, escape="\\"),
                PurchaseRequest.description.ilike(pattern, escape="\\"),
            )
        )
    if category:
        filters.append(PurchaseRequest.category == category)
    if status:
        filters.append(PurchaseRequest.status == status)
    return filters


def list_requests(
    db: Session,
    *,
    q: str | None,
    category: str | None,
    status: str | None,
    sort: str,
    limit: int,
    offset: int,
) -> list[PurchaseRequest]:
    filters = _filters(q, category, status)
    if sort == "price-desc":
        order = (
            PurchaseRequest.price_max.desc(),
            PurchaseRequest.created_at.desc(),
            PurchaseRequest.id.desc(),
        )
    elif sort == "price-asc":
        order = (
            PurchaseRequest.price_max.asc(),
            PurchaseRequest.created_at.desc(),
            PurchaseRequest.id.desc(),
        )
    else:
        order = (PurchaseRequest.created_at.desc(), PurchaseRequest.id.desc())
    return list(
        db.scalars(
            select(PurchaseRequest).where(*filters).order_by(*order).limit(limit).offset(offset)
        )
    )


def count_requests(db: Session, *, q: str | None, category: str | None, status: str | None) -> int:
    return int(
        db.scalar(
            select(func.count()).select_from(PurchaseRequest).where(*_filters(q, category, status))
        )
        or 0
    )
