from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.api.auth import router as auth_router
from app.core.config import get_settings
from app.schemas.auth import ErrorDetail, ErrorEnvelope
from app.services.auth import AuthError


def error_response(status_code: int, code: str, message: str, fields: dict[str, list[str]] | None = None) -> JSONResponse:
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
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > 8192:
            response: Response = error_response(413, "REQUEST_TOO_LARGE", "요청 본문이 너무 큽니다.")
        else:
            response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(AuthError)
    async def auth_error_handler(_: Request, error: AuthError) -> JSONResponse:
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
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_: Request, error: RequestValidationError) -> JSONResponse:
        # Unmatched routes and future DTOs still obey the public error envelope.
        return error_response(422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.")

    @app.exception_handler(Exception)
    async def unexpected_error_handler(_: Request, error: Exception) -> JSONResponse:
        return error_response(500, "INTERNAL_ERROR", "예상하지 못한 오류가 발생했어요.")

    app.include_router(auth_router)
    return app


app = create_app()
