from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db, get_settings, get_storage, require_allowed_origin
from app.api.json_body import parse_json_body
from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.requests import (
    CATEGORY_VALUES,
    STATUS_VALUES,
    PurchaseRequestCreate,
    PurchaseRequestEnvelope,
    PurchaseRequestPage,
)
from app.services import purchase_requests
from app.services.auth import authenticated_user

router = APIRouter(prefix="/api/requests", tags=["requests"])


def _body_fields(error: ValidationError) -> dict[str, list[str]]:
    fields: dict[str, list[str]] = {}
    aliases = {"price_min": "priceMin", "price_max": "priceMax", "photo_ids": "photoIds"}
    for item in error.errors():
        loc = item.get("loc", ())
        key = aliases.get(str(loc[-1]), str(loc[-1])) if loc else "_form"
        if not loc and "상한은 하한" in str(item.get("msg", "")):
            key = "priceMax"
        if key not in {
            "title",
            "category",
            "specs",
            "priceMin",
            "priceMax",
            "location",
            "description",
            "photoIds",
        }:
            key = "_form"
        message = str(item.get("msg", "입력 내용을 확인해 주세요.")).replace("Value error, ", "")
        fields.setdefault(key, []).append(message)
    return fields


def _query_error(field: str) -> AppError:
    return AppError(
        422,
        "VALIDATION_ERROR",
        "입력 내용을 확인해 주세요.",
        {field: ["입력 내용을 확인해 주세요."]},
    )


@router.get("", response_model=PurchaseRequestPage, response_model_exclude_none=True)
async def list_route(request: Request, db: Session = Depends(get_db), storage=Depends(get_storage)):
    params = request.query_params
    q = params.get("q")
    if q is not None:
        q = q.strip()
        if len(q) > 50:
            raise _query_error("q")
        q = q or None
    category = params.get("category")
    if category is not None and category not in CATEGORY_VALUES:
        raise _query_error("category")
    status = params.get("status")
    if status is not None and status not in STATUS_VALUES:
        raise _query_error("status")
    sort = params.get("sort", "latest")
    if sort not in {"latest", "price-desc", "price-asc", "applications"}:
        raise _query_error("sort")
    try:
        limit = int(params.get("limit", "20"))
    except ValueError as error:
        raise _query_error("limit") from error
    try:
        offset = int(params.get("offset", "0"))
    except ValueError as error:
        raise _query_error("offset") from error
    if not 1 <= limit <= 50:
        raise _query_error("limit")
    if not 0 <= offset <= 10000:
        raise _query_error("offset")
    items, total = purchase_requests.list_page(
        db,
        q=q,
        category=category,
        status=status,
        sort=sort,
        limit=limit,
        offset=offset,
        storage=storage,
    )
    return PurchaseRequestPage(items=items, total=total, limit=limit, offset=offset)


@router.get(
    "/{request_id}", response_model=PurchaseRequestEnvelope, response_model_exclude_none=True
)
async def detail_route(
    request_id: str, db: Session = Depends(get_db), storage=Depends(get_storage)
):
    try:
        parsed_id = UUID(request_id)
    except ValueError as error:
        raise AppError(404, "REQUEST_NOT_FOUND", "찾으시는 구매요청이 없어요.") from error
    request = purchase_requests.get(db, parsed_id, storage=storage)
    if not request:
        raise AppError(404, "REQUEST_NOT_FOUND", "찾으시는 구매요청이 없어요.")
    return PurchaseRequestEnvelope(request=request)


@router.post(
    "", status_code=201, response_model=PurchaseRequestEnvelope, response_model_exclude_none=True
)
async def create_route(
    request: Request,
    response: Response,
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
    payload = await parse_json_body(request, PurchaseRequestCreate, _body_fields)
    created = purchase_requests.create(db, buyer=buyer, payload=payload, storage=storage)
    response.headers["Location"] = f"/api/requests/{created.id}"
    return PurchaseRequestEnvelope(request=created)
