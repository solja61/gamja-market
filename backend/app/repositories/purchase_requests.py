from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db.models import PurchaseRequest, SellerApplication


def _application_count():
    return (
        select(func.count())
        .select_from(SellerApplication)
        .where(SellerApplication.request_id == PurchaseRequest.id)
        .correlate(PurchaseRequest)
        .scalar_subquery()
        .label("application_count")
    )


def add(db: Session, request: PurchaseRequest) -> PurchaseRequest:
    db.add(request)
    return request


def get_by_id(db: Session, request_id: UUID) -> tuple[PurchaseRequest, int] | None:
    return db.execute(
        select(PurchaseRequest, _application_count()).where(PurchaseRequest.id == request_id)
    ).one_or_none()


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
) -> list[tuple[PurchaseRequest, int]]:
    filters = _filters(q, category, status)
    application_count = _application_count()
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
    elif sort == "applications":
        order = (
            application_count.desc(),
            PurchaseRequest.created_at.desc(),
            PurchaseRequest.id.desc(),
        )
    else:
        order = (PurchaseRequest.created_at.desc(), PurchaseRequest.id.desc())
    return list(
        db.execute(
            select(PurchaseRequest, application_count)
            .where(*filters)
            .order_by(*order)
            .limit(limit)
            .offset(offset)
        ).all()
    )


def count_requests(db: Session, *, q: str | None, category: str | None, status: str | None) -> int:
    return int(
        db.scalar(
            select(func.count()).select_from(PurchaseRequest).where(*_filters(q, category, status))
        )
        or 0
    )
