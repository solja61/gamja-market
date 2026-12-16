from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, get_settings, get_storage, require_allowed_origin
from app.api.json_body import parse_json_body
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.request_photos import PhotoTicketCreate, PhotoTicketEnvelope
from app.services import request_photos
from app.services.auth import authenticated_user

router = APIRouter(prefix="/api/request-photos", tags=["request-photos"])


def _body_fields(error: ValidationError) -> dict[str, list[str]]:
    fields: dict[str, list[str]] = {}
    aliases = {"content_type": "contentType"}
    for item in error.errors():
        loc = item.get("loc", ())
        key = aliases.get(str(loc[-1]), str(loc[-1])) if loc else "_form"
        if key not in {"contentType", "size"}:
            key = "_form"
        message = str(item.get("msg", "입력 내용을 확인해 주세요.")).replace("Value error, ", "")
        fields.setdefault(key, []).append(message)
    return fields


@router.post("", status_code=201, response_model=PhotoTicketEnvelope)
async def create_ticket_route(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    storage=Depends(get_storage),
):
    require_allowed_origin(request, settings)
    try:
        buyer = authenticated_user(db, request.cookies.get(settings.session_cookie_name))
    except AppError as error:
        if error.status_code == 401:
            error.clear_session_cookie = True
        raise
    payload = await parse_json_body(request, PhotoTicketCreate, _body_fields)
    return PhotoTicketEnvelope(
        photo=request_photos.create_ticket(db, buyer=buyer, payload=payload, storage=storage)
    )
