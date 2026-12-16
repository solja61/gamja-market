from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db.models import ChatRoom, PurchaseRequest, SellerApplication


def lock_request_for_share(db: Session, request_id: UUID) -> PurchaseRequest | None:
    return db.scalar(
        select(PurchaseRequest)
        .where(PurchaseRequest.id == request_id)
        .with_for_update(read=True)
    )


def get_request(db: Session, request_id: UUID) -> PurchaseRequest | None:
    return db.scalar(select(PurchaseRequest).where(PurchaseRequest.id == request_id))


def insert_application_on_conflict_nothing(
    db: Session,
    *,
    application_id: UUID,
    request_id: UUID,
    seller_id: UUID,
    offered_price: int,
    item_condition: str,
    message: str,
) -> SellerApplication | None:
    statement = (
        insert(SellerApplication)
        .values(
            id=application_id,
            request_id=request_id,
            seller_id=seller_id,
            offered_price=offered_price,
            item_condition=item_condition,
            message=message,
        )
        .on_conflict_do_nothing(constraint="uq_seller_applications_request_seller")
        .returning(SellerApplication)
    )
    return db.scalar(statement)


def insert_chat_room(
    db: Session,
    *,
    room_id: UUID,
    application_id: UUID,
    request_id: UUID,
    buyer_id: UUID,
    seller_id: UUID,
) -> ChatRoom:
    room = ChatRoom(
        id=room_id,
        application_id=application_id,
        request_id=request_id,
        buyer_id=buyer_id,
        seller_id=seller_id,
    )
    db.add(room)
    db.flush()
    return room


def list_by_request(db: Session, request_id: UUID) -> list[tuple[SellerApplication, UUID | None]]:
    return list(
        db.execute(
            select(SellerApplication, ChatRoom.id)
            .outerjoin(ChatRoom, ChatRoom.application_id == SellerApplication.id)
            .where(SellerApplication.request_id == request_id)
            .order_by(SellerApplication.created_at.asc(), SellerApplication.id.asc())
        ).all()
    )


def get_by_request_and_seller(
    db: Session, request_id: UUID, seller_id: UUID
) -> tuple[SellerApplication, UUID | None] | None:
    return db.execute(
        select(SellerApplication, ChatRoom.id)
        .outerjoin(ChatRoom, ChatRoom.application_id == SellerApplication.id)
        .where(
            SellerApplication.request_id == request_id,
            SellerApplication.seller_id == seller_id,
        )
    ).one_or_none()


def count_by_request(db: Session, request_id: UUID) -> int:
    return int(
        db.scalar(
            select(func.count()).select_from(SellerApplication).where(SellerApplication.request_id == request_id)
        )
        or 0
    )
