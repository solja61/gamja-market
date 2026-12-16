from uuid import UUID

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import User
from app.repositories import chat_rooms
from app.schemas.applications import (
    ChatRoomApplicationOut,
    ChatRoomOut,
    ChatRoomRequestOut,
)


def _nickname(user_id: UUID) -> str:
    return f"감자-{user_id.hex[:6].upper()}"


def get(db: Session, *, room_id: UUID, participant: User) -> ChatRoomOut:
    try:
        row = chat_rooms.get_for_participant(db, room_id, participant.id)
        if not row:
            raise AppError(404, "CHAT_ROOM_NOT_FOUND", "채팅방을 찾을 수 없어요.")
        room, application, request = row
        return ChatRoomOut(
            id=room.id,
            application_id=application.id,
            request=ChatRoomRequestOut(id=request.id, title=request.title, status=request.status),
            buyer_nickname=_nickname(room.buyer_id),
            seller_nickname=_nickname(room.seller_id),
            my_role="BUYER" if participant.id == room.buyer_id else "SELLER",
            application=ChatRoomApplicationOut(
                offered_price=application.offered_price,
                item_condition=application.item_condition,
                message=application.message,
            ),
            created_at=room.created_at,
        )
    except AppError:
        raise
    except SQLAlchemyError as error:
        raise AppError(503, "SERVICE_UNAVAILABLE", "서비스를 일시적으로 사용할 수 없어요.") from error
