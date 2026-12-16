from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db.models import ChatRoom, PurchaseRequest, SellerApplication


def get_for_participant(
    db: Session, room_id: UUID, user_id: UUID
) -> tuple[ChatRoom, SellerApplication, PurchaseRequest] | None:
    return db.execute(
        select(ChatRoom, SellerApplication, PurchaseRequest)
        .join(SellerApplication, SellerApplication.id == ChatRoom.application_id)
        .join(PurchaseRequest, PurchaseRequest.id == ChatRoom.request_id)
        .where(ChatRoom.id == room_id, or_(ChatRoom.buyer_id == user_id, ChatRoom.seller_id == user_id))
    ).one_or_none()
