import json
from collections.abc import Callable

from fastapi import Request
from pydantic import BaseModel, ValidationError

from app.core.errors import AppError


async def parse_json_body[SchemaT: BaseModel](
    request: Request,
    schema: type[SchemaT],
    error_fields: Callable[[ValidationError], dict[str, list[str]]],
) -> SchemaT:
    content_type = request.headers.get("content-type", "")
    if not content_type.lower().startswith("application/json"):
        raise AppError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON 요청만 허용합니다.")
    body = await request.body()
    if len(body) > 8192:
        raise AppError(413, "REQUEST_TOO_LARGE", "요청 본문이 너무 큽니다.")
    try:
        data = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise AppError(400, "INVALID_JSON", "JSON 형식이 올바르지 않습니다.") from error
    if not isinstance(data, dict):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "입력 내용을 확인해 주세요.",
            {"_form": ["입력 내용을 확인해 주세요."]},
        )
    try:
        return schema.model_validate(data)
    except ValidationError as error:
        raise AppError(
            422, "VALIDATION_ERROR", "입력 내용을 확인해 주세요.", error_fields(error)
        ) from error
