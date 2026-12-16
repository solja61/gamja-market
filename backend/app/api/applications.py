from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, get_settings, require_allowed_origin
from app.api.json_body import parse_json_body
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.applications import (
    ApplicationCreatedOut,
    ApplicationListOut,
    ChatRoomCreatedOut,
    SellerApplicationCreate,
    SellerApplicationOut,
)
from app.services import applications
from app.services.auth import authenticated_user, optional_user

router = APIRouter(prefix="/api/requests", tags=["applications"])


def _body_fields(error: ValidationError) -> dict[str, list[str]]:
    aliases = {"offered_price": "offeredPrice", "item_condition": "itemCondition"}
    fields: dict[str, list[str]] = {}
    for item in error.errors():
        loc = item.get("loc", ())
        field = aliases.get(str(loc[-1]), str(loc[-1])) if loc else "_form"
        message = str(item.get("msg", "입력 내용을 확인해 주세요.")).replace("Value error, ", "")
        fields.setdefault(field, []).append(message)
    return fields


def _request_id(value: str) -> UUID:
    try:
        return UUID(value)
    except ValueError as error:
        raise AppError(404, "REQUEST_NOT_FOUND", "찾으시는 구매요청이 없어요.") from error


def _out(created) -> ApplicationCreatedOut:
    application = created.application
    return ApplicationCreatedOut(
        application=SellerApplicationOut(
            id=application.id,
            request_id=application.request_id,
            seller_nickname=f"감자-{application.seller_id.hex[:6].upper()}",
            offered_price=application.offered_price,
            item_condition=application.item_condition,
            message=application.message,
            chat_room_id=created.chat_room.id,
            created_at=application.created_at,
        ),
        chat_room=ChatRoomCreatedOut(id=created.chat_room.id),
    )


@router.post("/{request_id}/applications", status_code=201, response_model=ApplicationCreatedOut)
async def create_route(
    request_id: str,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    require_allowed_origin(request, settings)
    try:
        seller = authenticated_user(db, request.cookies.get(settings.session_cookie_name))
    except AppError as error:
        if error.status_code == 401:
            error.clear_session_cookie = True
        raise
    payload = await parse_json_body(request, SellerApplicationCreate, _body_fields)
    created = applications.create(
        db, request_id=_request_id(request_id), seller=seller, payload=payload
    )
    return _out(created)


@router.get("/{request_id}/applications", response_model=ApplicationListOut)
async def list_route(
    request_id: str,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    viewer = optional_user(db, request.cookies.get(settings.session_cookie_name))
    return applications.list_for_request(db, request_id=_request_id(request_id), viewer=viewer)
