from uuid import UUID

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, get_settings
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.applications import ChatRoomEnvelope
from app.services import chat_rooms
from app.services.auth import authenticated_user

router = APIRouter(prefix="/api/chat-rooms", tags=["chat-rooms"])


@router.get("/{chat_room_id}", response_model=ChatRoomEnvelope)
async def detail_route(
    chat_room_id: str,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        participant = authenticated_user(db, request.cookies.get(settings.session_cookie_name))
    except AppError as error:
        if error.status_code == 401:
            error.clear_session_cookie = True
        raise
    try:
        room_id = UUID(chat_room_id)
    except ValueError as error:
        raise AppError(404, "CHAT_ROOM_NOT_FOUND", "채팅방을 찾을 수 없어요.") from error
    return ChatRoomEnvelope(chat_room=chat_rooms.get(db, room_id=room_id, participant=participant))
