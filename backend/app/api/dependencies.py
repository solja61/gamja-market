from fastapi import Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.services.auth import AuthError, authenticated_user


def require_allowed_origin(request: Request, settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    if request.headers.get("origin") not in settings.frontend_origins:
        raise AuthError(403, "ORIGIN_NOT_ALLOWED", "허용되지 않은 요청 출처입니다.")


def get_current_user(request: Request, db: Session, settings: Settings) -> object:
    return authenticated_user(db, request.cookies.get(settings.session_cookie_name))


__all__ = ["get_db", "get_settings", "get_current_user", "require_allowed_origin"]
