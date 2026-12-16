from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.storage import SupabaseStorage
from app.db.session import get_db
from app.services.auth import AuthError, authenticated_user


def _request_origin(request: Request) -> str | None:
    """요청이 도착한 공개 출처(scheme://host). Vercel 프록시 뒤에서는 X-Forwarded-*를 따른다."""
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    if not host:
        return None
    scheme = request.headers.get("x-forwarded-proto") or request.url.scheme
    return f"{scheme.split(',')[0].strip()}://{host.split(',')[0].strip()}"


def require_allowed_origin(request: Request, settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    origin = request.headers.get("origin")
    if origin and origin in settings.frontend_origins:
        return
    # Vercel Services로 프론트와 API가 같은 도메인에서 서비스되므로, 어떤 배포 도메인
    # (production 별칭, 배포 URL 등)으로 접속하든 동일 출처 요청은 허용한다.
    # 브라우저는 Origin/Host를 위조할 수 없으므로 CSRF 방어 수준은 유지된다.
    if origin and origin == _request_origin(request):
        return
    raise AuthError(403, "ORIGIN_NOT_ALLOWED", "허용되지 않은 요청 출처입니다.")


def get_current_user(request: Request, db: Session, settings: Settings) -> object:
    return authenticated_user(db, request.cookies.get(settings.session_cookie_name))


def get_storage(settings: Settings = Depends(get_settings)):
    if not (settings.supabase_url and settings.supabase_secret_key and settings.photo_bucket):
        return None
    return SupabaseStorage(
        supabase_url=settings.supabase_url,
        secret_key=settings.supabase_secret_key.get_secret_value(),
        bucket=settings.photo_bucket,
    )


__all__ = ["get_db", "get_settings", "get_current_user", "get_storage", "require_allowed_origin"]
