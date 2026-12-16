from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.api.auth import router as auth_router
from app.api.applications import router as applications_router
from app.api.chat_rooms import router as chat_rooms_router
from app.api.request_photos import router as request_photos_router
from app.api.requests import router as requests_router
from app.core.config import get_settings
from app.core.errors import AppError
from app.schemas.auth import ErrorDetail, ErrorEnvelope


def error_response(
    status_code: int, code: str, message: str, fields: dict[str, list[str]] | None = None
) -> JSONResponse:
    body = ErrorEnvelope(error=ErrorDetail(code=code, message=message, fields=fields or {}))
    return JSONResponse(status_code=status_code, content=body.model_dump())


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Gamja Market API")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.frontend_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def limit_and_disable_cache(request: Request, call_next):
        response: Response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(AppError)
    async def app_error_handler(_: Request, error: AppError) -> JSONResponse:
        response = error_response(error.status_code, error.code, error.message, error.fields)
        if error.clear_session_cookie:
            settings = get_settings()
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
        if error.retry_after:
            response.headers["Retry-After"] = error.retry_after
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_: Request, error: RequestValidationError) -> JSONResponse:
        # Unmatched routes and future DTOs still obey the public error envelope.
        return error_response(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.")

    @app.exception_handler(Exception)
    async def unexpected_error_handler(_: Request, error: Exception) -> JSONResponse:
        return error_response(500, "INTERNAL_ERROR", "예상하지 못한 오류가 발생했어요.")

    app.include_router(auth_router)
    app.include_router(requests_router)
    app.include_router(applications_router)
    app.include_router(chat_rooms_router)
    app.include_router(request_photos_router)
    return app


app = create_app()
