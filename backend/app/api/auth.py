import json
from datetime import UTC, datetime, timedelta
from typing import TypeVar

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, get_settings, require_allowed_origin
from app.core.config import Settings
from app.schemas.auth import LoginCredentials, SignupCredentials, UserEnvelope, UserOut
from app.services.auth import AuthError, authenticated_user, login, logout, signup

router = APIRouter(prefix="/api/auth", tags=["auth"])
SchemaT = TypeVar("SchemaT", bound=BaseModel)


def _error_fields(error: ValidationError) -> dict[str, list[str]]:
    fields: dict[str, list[str]] = {}
    for item in error.errors():
        loc = item.get("loc", ())
        key = str(loc[-1]) if loc else "_form"
        if key not in {"email", "password"}:
            key = "_form"
        message = "입력 내용을 확인해 주세요."
        if key == "email":
            message = "올바른 이메일을 입력해 주세요."
        elif key == "password" and item.get("type") == "value_error":
            message = str(item.get("msg", message)).replace("Value error, ", "")
        fields.setdefault(key, []).append(message)
    return fields


async def parse_json_credentials(request: Request, schema: type[SchemaT]) -> SchemaT:
    content_type = request.headers.get("content-type", "")
    if not content_type.lower().startswith("application/json"):
        raise AuthError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON 요청만 허용합니다.")
    body = await request.body()
    if len(body) > 8192:
        raise AuthError(413, "REQUEST_TOO_LARGE", "요청 본문이 너무 큽니다.")
    try:
        data = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise AuthError(400, "INVALID_JSON", "JSON 형식이 올바르지 않습니다.") from error
    try:
        return schema.model_validate(data)
    except ValidationError as error:
        raise AuthError(
            422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", _error_fields(error)
        ) from error


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.session_ttl_seconds,
        expires=datetime.now(UTC) + timedelta(seconds=settings.session_ttl_seconds),
        httponly=True,
        secure=settings.production,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value="",
        max_age=0,
        expires=0,
        httponly=True,
        secure=settings.production,
        samesite="lax",
        path="/",
    )


@router.post("/signup", status_code=201, response_model=UserEnvelope)
async def signup_route(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    require_allowed_origin(request, settings)
    credentials = await parse_json_credentials(request, SignupCredentials)
    user, token = signup(db, email=credentials.email, password=credentials.password, settings=settings)
    set_session_cookie(response, token, settings)
    return UserEnvelope(user=UserOut.model_validate(user))


@router.post("/login", response_model=UserEnvelope)
async def login_route(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    require_allowed_origin(request, settings)
    credentials = await parse_json_credentials(request, LoginCredentials)
    user, token = login(
        db,
        email=credentials.email,
        password=credentials.password,
        current_token=request.cookies.get(settings.session_cookie_name),
        settings=settings,
    )
    set_session_cookie(response, token, settings)
    return UserEnvelope(user=UserOut.model_validate(user))


@router.get("/me", response_model=UserEnvelope)
async def me_route(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        user = authenticated_user(db, request.cookies.get(settings.session_cookie_name))
    except AuthError as error:
        if error.status_code == 401:
            error.clear_session_cookie = True
        raise
    return UserEnvelope(user=UserOut.model_validate(user))


@router.post("/logout", status_code=204)
async def logout_route(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    require_allowed_origin(request, settings)
    logout(db, request.cookies.get(settings.session_cookie_name))
    clear_session_cookie(response, settings)
    response.status_code = 204
    return None
